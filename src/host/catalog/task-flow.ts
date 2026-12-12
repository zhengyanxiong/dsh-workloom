/**
 * Catalog persistence for a task's declared dev-flow.
 *
 * The pure transition rules live in `src/domain/flow.ts`; this module only
 * validates that a state still matches its declaration, applies the task status
 * change, stamps timestamps and records audit.
 */
import { randomUUID } from 'node:crypto'
import { completeFlowTask, transitionTask as transitionTaskState } from '../../domain/task.ts'
import { startFlowState, type StageArtifact, type TaskFlowState } from '../../domain/flow.ts'
import { attachRunArtifact } from '../../domain/stage-run.ts'
import type { AuditEntry, AuditEvent } from '../../domain/audit.ts'
import type { CatalogSnapshot, TaskRecord } from '../../api/records.ts'
import type { ApplyStageStateInput } from './contract.ts'
import { CatalogError } from './errors.ts'
import { nowIso } from './schema.ts'
import { taskIn } from './selectors.ts'

/** Catalog transaction and audit surface used by flow persistence. */
export interface TaskFlowRuntime {
  transaction<T>(operation: (draft: CatalogSnapshot) => Promise<T> | T): Promise<T>
  recordAudit(
    draft: CatalogSnapshot,
    event: AuditEvent,
    actor: AuditEntry['actor'],
    fields?: Omit<AuditEntry, 'id' | 'at' | 'event' | 'actor'>,
  ): void
}

function requireFlow(task: TaskRecord): { flow: NonNullable<TaskRecord['flow']>; state: TaskFlowState } {
  if (task.flow === undefined || task.flowState === undefined) {
    throw new CatalogError('invalid_task', 'task has no declared flow')
  }
  return { flow: task.flow, state: task.flowState }
}

function aligned(flow: NonNullable<TaskRecord['flow']>, state: TaskFlowState): boolean {
  if (state.stages.length !== flow.stages.length) return false
  if (state.current >= flow.stages.length) return false
  return flow.stages.every((stage, index) => state.stages[index]?.extensionId === stage.extensionId)
}

/**
 * Start a declared flow when its task's first attempt starts.
 *
 * @param runtime - catalog transaction surface.
 * @param taskId - task identity.
 * @returns the task with the first stage running, or the unchanged task.
 */
export function startFlow(runtime: TaskFlowRuntime, taskId: TaskRecord['id']): Promise<TaskRecord> {
  return runtime.transaction(draft => {
    const task = taskIn(draft, taskId)
    if (task.flow === undefined || task.flowState === undefined) return task
    const flowState = startFlowState(task.flow, task.flowState)
    if (flowState === task.flowState) return task
    const next: TaskRecord = { ...task, flowState, updatedAt: nowIso() }
    draft.tasks[draft.tasks.indexOf(task)] = next
    runtime.recordAudit(draft, 'task.transitioned', 'agent', { taskId, detail: 'flow started' })
    return next
  })
}

/**
 * Persist one stage transition and its optional task status change together.
 *
 * @param runtime - catalog transaction surface.
 * @param taskId - task identity.
 * @param input - next flow state, optional target status and audit event.
 * @returns the persisted task.
 */
export function applyStageState(
  runtime: TaskFlowRuntime,
  taskId: TaskRecord['id'],
  input: ApplyStageStateInput,
): Promise<TaskRecord> {
  return runtime.transaction(draft => {
    const task = taskIn(draft, taskId)
    const { flow } = requireFlow(task)
    if (!aligned(flow, input.flowState)) throw new CatalogError('invalid_task', 'flow state does not match the declaration')
    // The stage gate is the human review for a flow task. Approving the last
    // stage completes the task even though the legacy task table only allows
    // running→review; without this, a one-stage flow could never finish.
    const lastStage = flow.stages.length - 1
    const flowComplete = input.targetStatus === 'completed'
      && input.actor === 'human'
      && task.status !== 'completed'
      && task.attempts.length > 0
      && (task.status === 'running' || task.status === 'review')
      && input.flowState.current === lastStage
      && input.flowState.stages[lastStage]?.status === 'passed'
    const transitioned = flowComplete
      ? { ...task, ...completeFlowTask(task) }
      : input.targetStatus !== undefined && input.targetStatus !== task.status
        ? { ...task, ...transitionTaskState(task, input.targetStatus, input.actor) }
        : task
    const next: TaskRecord = { ...transitioned, flowState: input.flowState, updatedAt: nowIso() }
    draft.tasks[draft.tasks.indexOf(task)] = next
    runtime.recordAudit(draft, input.audit, input.actor === 'agent' ? 'agent' : 'human', {
      taskId,
      ...(input.detail === undefined ? {} : { detail: input.detail }),
    })
    return next
  })
}

/**
 * Attach the Host-written Markdown path to an artifact created before files
 * were kept beside the catalog.
 *
 * @param runtime - catalog transaction surface.
 * @param taskId - task identity.
 * @param artifactId - artifact whose file path is being recorded.
 * @param filePath - absolute path of the written Markdown copy.
 * @returns the task after the update, or the unchanged task.
 */
export function attachStageArtifactFile(
  runtime: TaskFlowRuntime,
  taskId: TaskRecord['id'],
  artifactId: string,
  filePath: string,
): Promise<TaskRecord> {
  return runtime.transaction(draft => {
    const task = taskIn(draft, taskId)
    const artifacts = task.artifacts
    if (artifacts === undefined) return task
    const index = artifacts.findIndex(artifact => artifact.id === artifactId)
    const current = artifacts[index]
    if (current === undefined || current.filePath !== undefined) return task
    const nextArtifacts = [...artifacts]
    nextArtifacts[index] = { ...current, filePath }
    const next: TaskRecord = { ...task, artifacts: nextArtifacts, updatedAt: nowIso() }
    draft.tasks[draft.tasks.indexOf(task)] = next
    runtime.recordAudit(draft, 'task.updated', 'agent', {
      taskId,
      detail: `artifact file ${String(current.stageId)}`,
    })
    return next
  })
}

/**
 * Record a submitted artifact on the run that produced it.
 *
 * @param runtime - catalog transaction surface.
 * @param taskId - task identity.
 * @param artifactId - artifact identity already stored on the task.
 * @returns the task after the update, or the unchanged task when no run matches.
 */
export function recordStageRunArtifact(
  runtime: TaskFlowRuntime,
  taskId: TaskRecord['id'],
  artifactId: string,
): Promise<TaskRecord> {
  return runtime.transaction(draft => {
    const task = taskIn(draft, taskId)
    const artifact = task.artifacts?.find(candidate => candidate.id === artifactId)
    if (artifact === undefined || task.flowState === undefined) return task
    const flowState = attachRunArtifact(task.flowState, artifact.stageId, artifactId)
    if (flowState === task.flowState) return task
    const next: TaskRecord = { ...task, flowState, updatedAt: nowIso() }
    draft.tasks[draft.tasks.indexOf(task)] = next
    return next
  })
}

/**
 * Append one Host-owned stage artifact, deduplicating identical content.
 *
 * @param runtime - catalog transaction surface.
 * @param taskId - task identity.
 * @param input - artifact content and provenance; identity and timestamps are Host-owned.
 * @returns the persisted artifact, existing or new.
 */
export function addStageArtifact(
  runtime: TaskFlowRuntime,
  taskId: TaskRecord['id'],
  input: Omit<StageArtifact, 'id' | 'at' | 'updatedAt'> & { readonly id?: string | undefined },
): Promise<StageArtifact> {
  const content = input.content.slice(0, 65_536)
  if (content.trim() === '') throw new CatalogError('invalid_task', 'artifact content is empty')
  return runtime.transaction(draft => {
    const task = taskIn(draft, taskId)
    if (task.flow === undefined) throw new CatalogError('invalid_task', 'task has no declared flow')
    if (!task.flow.stages.some(stage => stage.extensionId === input.stageId)) {
      throw new CatalogError('invalid_task', 'artifact stage is not part of the flow')
    }
    const current = task.artifacts?.filter((artifact) => artifact.stageId === input.stageId).at(-1)
    if (current !== undefined && current.content === content) return current
    const at = nowIso()
    const artifact: StageArtifact = {
      ...input,
      content,
      id: input.id ?? randomUUID(),
      at,
      updatedAt: at,
    }
    const artifacts = [...(task.artifacts ?? []), artifact].slice(-20)
    const next: TaskRecord = { ...task, artifacts, updatedAt: at }
    draft.tasks[draft.tasks.indexOf(task)] = next
    runtime.recordAudit(draft, 'task.updated', 'agent', {
      taskId,
      detail: `artifact ${String(input.stageId)}`,
    })
    return artifact
  })
}
