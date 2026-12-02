import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { brandString } from '@deepseek-ai/dsh-brand'
import { afterAll, describe, expect, it } from 'vitest'
import type { ControlledApiDefinition, LoomExtensionDefinition, LoomExtensionId, LoomSessionId, LoomTaskId } from '../../src/api/extensions.ts'
import { LoomExtensionError } from '../../src/api/extensions.ts'
import { createCatalog } from '../../src/host/catalog.ts'
import { createLoomExtensionHost, ExtensionHostError } from '../../src/host/extension-host.ts'
import {
  dispatchExtension, dispatchExtensionForSession, ExtensionDispatchError, type ExtensionBindingLookup,
} from '../../src/host/service/extension-dispatch.ts'
import { registerLoomAgentTools, type LoomToolDefinition, type LoomToolRegistrar } from '../../src/host/tools.ts'

const extensionId = brandString<LoomExtensionId>('fake.extension')
const taskId = brandString<LoomTaskId>('task-1')
const sessionId = brandString<LoomSessionId>('session-1')
const otherSessionId = brandString<LoomSessionId>('session-2')

interface FakeConfig {
  readonly endpoint: string
}

const echoApi: ControlledApiDefinition<{ readonly query: string }, { readonly ok: boolean }> = {
  method: 'fake.query',
  parse(input) {
    if (typeof input !== 'object' || input === null || !('query' in input) || typeof input.query !== 'string') {
      throw new Error('invalid query')
    }
    return { query: input.query }
  },
  handle: async input => ({ ok: input.query === 'ok' }),
}

const failingApi: ControlledApiDefinition<{ readonly query: string }, { readonly ok: boolean }> = {
  method: 'fake.fail',
  parse: () => ({ query: 'x' }),
  handle: async () => {
    throw new LoomExtensionError('review_timeout', 'the remote review timed out')
  },
}

const definition: LoomExtensionDefinition<FakeConfig> = {
  id: extensionId,
  defaultEnabled: false,
  profileConfig: { endpoint: 'https://registered.test' },
  validateProfileConfig(value) {
    if (typeof value !== 'object' || value === null || !('endpoint' in value) || typeof value.endpoint !== 'string') {
      throw new Error('invalid profile config')
    }
    return { endpoint: value.endpoint }
  },
  activate(context) {
    context.registerControlledApi(echoApi)
    context.registerControlledApi(failingApi)
    return { dispose: () => undefined }
  },
}

interface Fixture {
  readonly host: ReturnType<typeof createLoomExtensionHost>
  readonly deps: Parameters<typeof dispatchExtension>[0]
}

/** Build a host with one registered extension plus the catalog view of its Session binding. */
function fixture(options: { readonly live?: boolean } = {}): Fixture {
  const host = createLoomExtensionHost()
  host.register(definition)
  const bindings: ExtensionBindingLookup = {
    findSessionTask: id => id === sessionId ? { taskId } : undefined,
  }
  const liveBindings = new Map<string, () => void>()
  if (options.live !== false) liveBindings.set(sessionId, host.bindSession({ sessionId, taskId }))
  const policySnapshot = () => ({ tasks: [{ id: taskId }], extensions: { [extensionId]: { enabled: true } } })
  return { host, deps: { extensionHost: host, bindings, liveBindings, policySnapshot } }
}

/** Capture the rejection instead of matching a message, so the code itself is asserted. */
async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise
  } catch (error) {
    return error
  }
  throw new Error('the call was expected to reject')
}

/** Assert the failure code through narrowing, so no cast hides the type. */
function expectCode(error: unknown, code: string): void {
  if (error instanceof ExtensionDispatchError || error instanceof ExtensionHostError) {
    expect(error.code).toBe(code)
    return
  }
  throw new Error(`unexpected failure: ${String(error)}`)
}

const call = { sessionId, extensionId, method: echoApi.method, input: { query: 'ok' } }
const sessionCall = call

describe('extension dispatch', () => {
  it('invokes the registered method for the trusted Session and Task pair', async () => {
    const { deps } = fixture()
    await expect(dispatchExtension(deps, { ...call, taskId })).resolves.toEqual({ ok: true })
  })

  it('rejects a Task the Session is not bound to', async () => {
    const { deps } = fixture()
    const error = await rejectionOf(dispatchExtension(deps, { ...call, taskId: brandString<LoomTaskId>('task-2') }))
    expect(error).toBeInstanceOf(ExtensionDispatchError)
    expectCode(error, 'extension_binding_required')
  })

  it('resolves the Task from the Session and releases the transient binding afterwards', async () => {
    const { host, deps } = fixture({ live: false })
    await expect(dispatchExtensionForSession(deps, sessionCall)).resolves.toEqual({ ok: true })
    // The binding existed only for that call: a direct call must not inherit it.
    const error = await rejectionOf(host.callExtension({ sessionId, taskId, extensionId, method: echoApi.method, input: { query: 'ok' }, enabled: true }))
    expect(error).toBeInstanceOf(ExtensionHostError)
  })

  it('rejects a Session without a catalog binding', async () => {
    const { deps } = fixture()
    await expect(dispatchExtensionForSession(deps, { ...sessionCall, sessionId: otherSessionId }))
      .rejects.toBeInstanceOf(ExtensionDispatchError)
  })

  it('does not let the Session-scoped path bypass the availability policy', async () => {
    const { deps } = fixture()
    const request = { ...sessionCall, enabled: true }
    const error = await rejectionOf(dispatchExtensionForSession({ ...deps, policySnapshot: () => ({ tasks: [{ id: taskId }] }) }, request))
    expect(error).toBeInstanceOf(ExtensionHostError)
    expectCode(error, 'extension_disabled')
  })

  it.each(['Remote', 'Agent'] as const)('%s resolves current task, catalog, then registered default', async entry => {
    const { deps } = fixture()
    const policy = (enabled: boolean) => ({ [extensionId]: { enabled } })
    let taskEnabled: boolean | undefined
    let globalEnabled: boolean | undefined
    const dispatch = {
      ...deps,
      policySnapshot: () => ({
        tasks: [{ id: taskId, extensions: taskEnabled === undefined ? {} : policy(taskEnabled) }],
        extensions: globalEnabled === undefined ? {} : policy(globalEnabled),
      }),
    }
    const request = { sessionId, extensionId, method: echoApi.method, input: { query: 'ok' } }
    const invoke = () => entry === 'Remote'
      ? dispatchExtension(dispatch, { ...request, taskId })
      : dispatchExtensionForSession(dispatch, request)
    await expect(invoke()).rejects.toMatchObject({ code: 'extension_disabled' })
    globalEnabled = true
    await expect(invoke()).resolves.toEqual({ ok: true })
    taskEnabled = false
    await expect(invoke()).rejects.toMatchObject({ code: 'extension_disabled' })
    globalEnabled = false
    taskEnabled = true
    await expect(invoke()).resolves.toEqual({ ok: true })
    taskEnabled = undefined
    await expect(invoke()).rejects.toMatchObject({ code: 'extension_disabled' })
  })

  it('keeps the extension code and message for the caller', async () => {
    const { deps } = fixture()
    const error = await rejectionOf(dispatchExtension(deps, { ...call, taskId, method: failingApi.method, input: {} }))
    expect(error).toBeInstanceOf(ExtensionHostError)
    expectCode(error, 'extension_failed')
    if (!(error instanceof ExtensionHostError)) throw new Error('expected a host failure')
    expect(error.message).toContain('review_timeout')
  })
})

describe('loom_call_extension tool', () => {
  const directories: string[] = []
  afterAll(async () => { await Promise.all(directories.map(directory => rm(directory, { recursive: true, force: true }))) })

  /** Register the Agent tools on a capturing registrar and hand back the extension tool. */
  async function registerTool(callExtension: Parameters<typeof registerLoomAgentTools>[4]): Promise<LoomToolDefinition> {
    const directory = await mkdtemp(join(tmpdir(), 'loom-extension-tool-'))
    directories.push(directory)
    const catalog = await createCatalog(join(directory, 'state.json'), async () => 'a'.repeat(40))
    const registered = new Map<string, LoomToolDefinition>()
    const registrar: LoomToolRegistrar = {
      register(tool) {
        registered.set(tool.name, tool)
        return () => { registered.delete(tool.name) }
      },
    }
    registerLoomAgentTools(registrar, catalog, undefined, undefined, callExtension)
    const tool = registered.get('loom_call_extension')
    if (tool === undefined) throw new Error('loom_call_extension was not registered')
    return tool
  }

  it('forwards the calling Session without letting it name a Task', async () => {
    const calls: unknown[] = []
    const tool = await registerTool(async request => {
      calls.push(request)
      return { runId: 'run-1', status: 'queued' }
    })
    const value = await tool.execute(
      { extensionId: 'ouroboros', method: 'ouroboros.create-run', input: { caseName: 'self_system_status' } },
      { agent: { session: { id: sessionId } } },
    )
    expect(calls).toEqual([{ sessionId, extensionId: 'ouroboros', method: 'ouroboros.create-run', input: { caseName: 'self_system_status' } }])
    const [text] = tool.output.render({}, value)
    expect(text?.text).toContain('run-1')
  })

  it('requires an owning Agent Session', async () => {
    const tool = await registerTool(async () => ({ ok: true }))
    await expect(tool.execute({ extensionId: 'ouroboros', method: 'ouroboros.create-run' }, {}))
      .rejects.toThrow(/owning Agent session/)
  })

  it('surfaces the extension failure instead of a generic tool error', async () => {
    const tool = await registerTool(async () => {
      throw new ExtensionHostError('extension_failed', 'review_timeout: the remote review timed out')
    })
    await expect(tool.execute({ extensionId: 'ouroboros', method: 'ouroboros.get-run', input: {} }, { agent: { session: { id: sessionId } } }))
      .rejects.toThrow(/review_timeout/)
  })
})
