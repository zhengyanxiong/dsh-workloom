/**
 * One Remote extension call with stage observation and error mapping.
 *
 * Kept outside `LoomService` so the facade stays a thin transport boundary;
 * the dispatch callback remains the caller's trusted Session→Task binding.
 */
import type { CallExtensionRequest, CallExtensionResult } from '../../api/extensions.ts'
import { ExtensionDispatchError } from './extension-dispatch.ts'
import { ExtensionHostError } from '../extension-host.ts'
import { serviceError } from './errors.ts'
import type { StageRuntime } from './stage-runtime.ts'

/** Callback that dispatches the already-authorized request. */
export type ExtensionInvoke = (request: CallExtensionRequest, input: unknown) => Promise<unknown>

/** Inputs for one stage-aware extension call. */
export interface ExtensionCallInput {
  readonly request: CallExtensionRequest
  readonly invoke: ExtensionInvoke
  readonly stage: StageRuntime
  readonly refresh: () => Promise<void>
  readonly warn: (message: string) => void
}

/**
 * Invoke one extension method, observe check results for the stage machine and
 * map dispatch/host failures onto the stable service error codes.
 *
 * @param input - request, authorized invoke, stage runtime and diagnostics.
 * @returns the extension payload encoded for the wire.
 * @throws Error with `extension_input_invalid`, `extension_binding_required` or
 *   `extension_call_failed`, or the original unexpected failure.
 */
export async function callExtensionWithStages(input: ExtensionCallInput): Promise<CallExtensionResult> {
  const value: unknown = (() => {
    try {
      return JSON.parse(input.request.input)
    } catch {
      throw serviceError('extension_input_invalid')
    }
  })()
  try {
    const result = await input.invoke(input.request, value)
    try {
      await input.stage.afterExtensionCall(
        input.request.taskId,
        input.request.extensionId,
        input.request.method,
        result,
      )
    } catch (error) {
      input.warn(`loom: stage observation failed: ${String(error)}`)
    }
    await input.refresh()
    return { value: JSON.stringify(result ?? null) }
  } catch (error) {
    if (error instanceof ExtensionDispatchError) {
      input.warn(`loom: ${input.request.extensionId}.${input.request.method} refused for session ${input.request.sessionId}`)
      throw serviceError('extension_binding_required')
    }
    if (error instanceof ExtensionHostError && error.code === 'extension_disabled') {
      try {
        await input.stage.onExtensionDisabled(
          input.request.extensionId,
          input.request.taskId,
          error.message,
        )
      } catch (stageError) {
        input.warn(`loom: disabled-extension observation failed: ${String(stageError)}`)
      }
    }
    if (input.request.method.endsWith('.check')) {
      try {
        await input.stage.onCheckFailure(
          input.request.taskId,
          input.request.extensionId,
          error instanceof Error ? error.message : 'check failed',
        )
      } catch (stageError) {
        input.warn(`loom: check degradation failed: ${String(stageError)}`)
      }
    }
    if (error instanceof ExtensionHostError) {
      input.warn(`loom: ${input.request.extensionId}.${input.request.method} failed for session ${input.request.sessionId}: ${error.code}: ${error.message}`)
      throw serviceError('extension_call_failed', `${error.code}: ${error.message}`)
    }
    throw error
  }
}
