/**
 * Owner-only persistence for editable stage playbooks.
 *
 * Built-in defaults ship in code; this store keeps only user overrides and a
 * bounded revision history. The file sits beside the Loom catalog.
 */
import { createHash } from 'node:crypto'
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type {
  StagePlaybook,
  StagePlaybookOutput,
  StagePlaybookResult,
  StagePlaybookRevision,
  StagePlaybookView,
} from '../../api/stage-playbook.ts'
import { BUILTIN_STAGE_PLAYBOOKS, STAGE_PLAYBOOK_ORDER, type BuiltinStagePlaybook } from '../extensions/stage-playbook-defaults.ts'

/** Stable failures raised while reading or writing stage playbooks. */
export type StagePlaybookErrorCode =
  | 'stage_playbook_invalid'
  | 'stage_playbook_missing'
  | 'stage_playbook_revision_conflict'
  | 'stage_playbook_failed'

/** A playbook failure carrying a stable code for the Remote layer. */
export class StagePlaybookError extends Error {
  /**
   * @param code - stable failure code.
   * @param message - explanation for the Settings page.
   */
  constructor(readonly code: StagePlaybookErrorCode, message: string) {
    super(message)
    this.name = 'StagePlaybookError'
  }
}

const REVISION_LIMIT = 20
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Shipped defaults for one stage, or undefined for an unknown id. */
export function builtinPlaybook(extensionId: string): BuiltinStagePlaybook | undefined {
  return Object.hasOwn(BUILTIN_STAGE_PLAYBOOKS, extensionId) ? BUILTIN_STAGE_PLAYBOOKS[extensionId] : undefined
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (isRecord(value)) {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

/** Content revision of one playbook. */
export function revisionOf(playbook: StagePlaybook): string {
  return createHash('sha256').update(stableJson(playbook)).digest('hex').slice(0, 16)
}

function readOutputs(value: unknown, builtin: StagePlaybook): StagePlaybookOutput[] {
  if (!Array.isArray(value) || value.length > 30) throw new StagePlaybookError('stage_playbook_invalid', '输出定义无效')
  const outputs = value.flatMap((item): StagePlaybookOutput[] => {
    if (!isRecord(item) || typeof item.id !== 'string' || typeof item.label !== 'string') return []
    if (typeof item.description !== 'string' || item.description.length > 500) return []
    if (item.required !== true && item.required !== false) return []
    if (item.id.length === 0 || item.id.length > 80 || item.label.length === 0 || item.label.length > 80) return []
    return [{ id: item.id, label: item.label, required: item.required, description: item.description }]
  })
  if (outputs.length !== value.length) throw new StagePlaybookError('stage_playbook_invalid', '输出定义包含无效字段')
  const seen = new Set<string>()
  for (const output of outputs) {
    if (seen.has(output.id)) throw new StagePlaybookError('stage_playbook_invalid', `输出章节重复：${output.id}`)
    seen.add(output.id)
  }
  for (const required of builtin.outputs) {
    const actual = outputs.find(output => output.id === required.id)
    if (actual === undefined || actual.label !== required.label || !actual.required) {
      throw new StagePlaybookError('stage_playbook_invalid', `内置输出章节不可删除或改名：${required.label}`)
    }
  }
  return outputs
}

/**
 * Validate one playbook against its shipped defaults.
 *
 * @param value - untrusted Settings input.
 * @param builtin - shipped playbook for the same stage.
 * @returns the normalized playbook.
 */
export function validateStagePlaybook(value: unknown, builtin: StagePlaybook): StagePlaybook {
  if (!isRecord(value) || value.extensionId !== builtin.extensionId) {
    throw new StagePlaybookError('stage_playbook_invalid', '阶段 id 不匹配')
  }
  if (typeof value.goal !== 'string' || value.goal.trim() === '' || value.goal.length > 500) {
    throw new StagePlaybookError('stage_playbook_invalid', '阶段目标不能为空且不超过 500 字')
  }
  if (typeof value.instructions !== 'string' || value.instructions.length > 4_000) {
    throw new StagePlaybookError('stage_playbook_invalid', '阶段做法不能超过 4000 字')
  }
  if (!Array.isArray(value.doneCriteria) || value.doneCriteria.length > 20) {
    throw new StagePlaybookError('stage_playbook_invalid', '完成标准数量无效')
  }
  const doneCriteria = value.doneCriteria.flatMap((item): string[] => {
    if (typeof item !== 'string') throw new StagePlaybookError('stage_playbook_invalid', '完成标准必须是文本')
    const text = item.trim()
    if (text === '') return []
    if (text.length > 300) throw new StagePlaybookError('stage_playbook_invalid', '完成标准单条不超过 300 字')
    return [text]
  })
  return {
    extensionId: builtin.extensionId,
    goal: value.goal.trim(),
    instructions: value.instructions,
    doneCriteria,
    outputs: readOutputs(value.outputs, builtin),
  }
}

interface PlaybookFile {
  version: 1
  playbooks: Record<string, StagePlaybook>
  revisions: Record<string, StagePlaybookRevision[]>
}

function emptyFile(): PlaybookFile {
  return { version: 1, playbooks: {}, revisions: {} }
}

function readFile(file: string): PlaybookFile {
  try {
    const raw: unknown = JSON.parse(readFileSync(file, 'utf8'))
    if (!isRecord(raw) || raw.version !== 1 || !isRecord(raw.playbooks) || !isRecord(raw.revisions)) return emptyFile()
    const playbooks: Record<string, StagePlaybook> = {}
    for (const [extensionId, value] of Object.entries(raw.playbooks)) {
      const builtin = builtinPlaybook(extensionId)
      if (builtin === undefined) continue
      try {
        playbooks[extensionId] = validateStagePlaybook(value, builtin.playbook)
      } catch {
        // A malformed override falls back to the shipped default.
      }
    }
    const revisions: Record<string, StagePlaybookRevision[]> = {}
    for (const extensionId of Object.keys(playbooks)) {
      const entries = raw.revisions[extensionId]
      if (!Array.isArray(entries)) continue
      revisions[extensionId] = entries.flatMap((entry): StagePlaybookRevision[] => {
        if (!isRecord(entry) || typeof entry.revision !== 'string' || typeof entry.savedAt !== 'string' || !isRecord(entry.playbook)) return []
        const builtin = builtinPlaybook(extensionId)
        if (builtin === undefined) return []
        try {
          return [{ revision: entry.revision, savedAt: entry.savedAt, playbook: validateStagePlaybook(entry.playbook, builtin.playbook) }]
        } catch {
          return []
        }
      }).slice(0, REVISION_LIMIT)
    }
    return { version: 1, playbooks, revisions }
  } catch {
    return emptyFile()
  }
}

function writeFile(file: string, value: PlaybookFile): void {
  mkdirSync(dirname(file), { recursive: true })
  const temporary = `${file}.tmp`
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  renameSync(temporary, file)
  chmodSync(file, 0o600)
}

/** Read and write the editable stage playbooks. */
export class StagePlaybookStore {
  /**
   * @param file - absolute path of the owner-only JSON file.
   */
  constructor(private readonly file: string) {}

  /** Read one view, merging the shipped default with the current override. */
  view(extensionId: string): StagePlaybookView {
    const builtin = builtinPlaybook(extensionId)
    if (builtin === undefined) throw new StagePlaybookError('stage_playbook_missing', `未知阶段：${extensionId}`)
    const file = readFile(this.file)
    const override = file.playbooks[extensionId]
    const playbook = override ?? builtin.playbook
    const revisions = file.revisions[extensionId] ?? []
    return {
      playbook,
      builtin: builtin.playbook,
      gateChecks: builtin.gateChecks,
      revision: revisionOf(playbook),
      isCustom: override !== undefined,
      ...(revisions[0] === undefined ? {} : { updatedAt: revisions[0].savedAt }),
      revisions,
    }
  }

  /** Read every stage view in flow order. */
  list(): readonly StagePlaybookView[] {
    return STAGE_PLAYBOOK_ORDER.map(extensionId => this.view(extensionId))
  }

  /** Read the effective playbook for prompt injection. */
  read(extensionId: string): StagePlaybook | undefined {
    try {
      return this.view(extensionId).playbook
    } catch {
      return undefined
    }
  }

  /** Save one playbook with the current revision as the optimistic lock. */
  save(extensionId: string, expectedRevision: string, value: unknown): StagePlaybookResult {
    const builtin = builtinPlaybook(extensionId)
    if (builtin === undefined) throw new StagePlaybookError('stage_playbook_missing', `未知阶段：${extensionId}`)
    const playbook = validateStagePlaybook(value, builtin.playbook)
    const current = this.view(extensionId)
    if (current.revision !== expectedRevision) {
      throw new StagePlaybookError('stage_playbook_revision_conflict', '阶段手册已被修改，请重新读取')
    }
    return this.write(extensionId, current, playbook)
  }

  /** Reset one stage to the shipped default. */
  reset(extensionId: string, expectedRevision: string): StagePlaybookResult {
    const builtin = builtinPlaybook(extensionId)
    if (builtin === undefined) throw new StagePlaybookError('stage_playbook_missing', `未知阶段：${extensionId}`)
    const current = this.view(extensionId)
    if (current.revision !== expectedRevision) {
      throw new StagePlaybookError('stage_playbook_revision_conflict', '阶段手册已被修改，请重新读取')
    }
    const file = readFile(this.file)
    delete file.playbooks[extensionId]
    const revision = revisionOf(builtin.playbook)
    file.revisions[extensionId] = this.appendHistory(file.revisions[extensionId] ?? [], {
      revision,
      savedAt: new Date().toISOString(),
      playbook: builtin.playbook,
    })
    writeFile(this.file, file)
    return { view: this.view(extensionId), revision, previousRevision: current.revision }
  }

  /** Restore one recorded playbook revision. */
  restore(extensionId: string, expectedRevision: string, revision: string): StagePlaybookResult {
    const builtin = builtinPlaybook(extensionId)
    if (builtin === undefined) throw new StagePlaybookError('stage_playbook_missing', `未知阶段：${extensionId}`)
    const current = this.view(extensionId)
    if (current.revision !== expectedRevision) {
      throw new StagePlaybookError('stage_playbook_revision_conflict', '阶段手册已被修改，请重新读取')
    }
    const target = current.revisions.find(entry => entry.revision === revision)
    if (target === undefined) throw new StagePlaybookError('stage_playbook_revision_conflict', '该修订不在本地历史中')
    return this.write(extensionId, current, validateStagePlaybook(target.playbook, builtin.playbook))
  }

  private write(extensionId: string, current: StagePlaybookView, playbook: StagePlaybook): StagePlaybookResult {
    const file = readFile(this.file)
    file.playbooks[extensionId] = playbook
    const revision = revisionOf(playbook)
    file.revisions[extensionId] = this.appendHistory(file.revisions[extensionId] ?? [], {
      revision,
      savedAt: new Date().toISOString(),
      playbook,
    })
    writeFile(this.file, file)
    return { view: this.view(extensionId), revision, previousRevision: current.revision }
  }

  private appendHistory(entries: readonly StagePlaybookRevision[], entry: StagePlaybookRevision): StagePlaybookRevision[] {
    const seen = new Set<string>()
    return [entry, ...entries].filter(candidate => {
      if (seen.has(candidate.revision)) return false
      seen.add(candidate.revision)
      return true
    }).slice(0, REVISION_LIMIT)
  }
}
