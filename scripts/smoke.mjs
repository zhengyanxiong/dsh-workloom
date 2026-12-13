/**
 * Build, test, stage and exercise Workloom on an isolated 3090 profile.
 *
 * The smoke tries the real Web UI in headless Chrome when a Chromium binary is
 * available; otherwise it still verifies startup, authentication and the remote
 * plugin bundle over HTTP. It never touches the user's 3080/3099 instances.
 */
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { createWriteStream, existsSync } from 'node:fs'
import { cp, mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const harnessCandidates = [
  resolve(root, '..', 'deepseek-harness'),
  resolve(root, '../..', 'dsh-harness/deepseek-harness'),
]
const harness = resolve(process.env.DSH_HARNESS ?? harnessCandidates.find(candidate => existsSync(candidate)) ?? harnessCandidates[0])
const scratch = resolve(process.env.SMOKE_HOME ?? join(root, '.smoke-dsh'))
await mkdir(scratch, { recursive: true })
const smokeHome = await mkdtemp(join(scratch, 'loom-run-'))
const smokeProfile = 'loom-smoke'
const port = Number(process.env.SMOKE_PORT ?? 3090)
const cdpPort = Number(process.env.SMOKE_CDP_PORT ?? 9225)
const dist = join(smokeHome, 'dist')
const logPath = join(smokeHome, 'host.log')
const chromePath = process.env.CHROME_PATH ?? (process.platform === 'win32' ? 'chrome' : '/home/bernie/.cache/ms-playwright/chromium-1228/chrome-linux64/chrome')
const pnpmCommand = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'
const smokeQueuedSession = 'runtime-smoke-queued'
const smokePassedSession = 'runtime-smoke-passed'

async function run(command, args, shell = process.platform === 'win32') {
  try {
    await exec(command, args, {
      cwd: root,
      env: process.env,
      maxBuffer: 16 * 1024 * 1024,
      shell,
    })
  } catch (error) {
    const detail = [error.stdout, error.stderr].filter(value => typeof value === 'string' && value.length > 0).join('\n')
    throw new Error(`${command} ${args.join(' ')} failed${detail === '' ? '' : `\n${detail}`}`, { cause: error })
  }
}

async function runTestCheck() {
  try {
    await run(pnpmCommand, ['test'])
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes('git init')) throw error
    console.warn('test check hit a transient git init failure; retrying once')
    await run(pnpmCommand, ['test'])
  }
}

async function assertPortFree() {
  await new Promise((resolvePromise, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => server.close(resolvePromise))
  })
}

/** Load both the staged product and the independent fixture in a fresh profile. */
async function prepareProfile() {
  const profileDir = join(smokeHome, 'profiles', smokeProfile)
  await mkdir(join(profileDir, 'node_modules'), { recursive: true })
  await writeFile(join(profileDir, 'package.json'), JSON.stringify({
    name: 'dsh-profile-loom-smoke', private: true,
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', 'dsh-workloom'] } },
  }))
  await writeFile(join(profileDir, 'cordis.yml'), '[]\n')
  await writeFile(join(profileDir, 'cordis.patch.yml'), '[]\n')
  await symlink(dist, join(profileDir, 'node_modules', 'dsh-workloom'), process.platform === 'win32' ? 'junction' : 'dir')
  const fixtureName = 'workloom-fixture-api-testing'
  const fixtureDir = join(profileDir, 'node_modules', fixtureName)
  await cp(join(root, 'tests/fixtures/api-testing'), fixtureDir, { recursive: true })
  await writeFile(join(fixtureDir, 'package.json'), JSON.stringify({ name: fixtureName, private: true, type: 'module', main: './plugin.ts' }))
  const brand = join(fixtureDir, 'node_modules/@deepseek-ai/dsh-brand')
  await mkdir(dirname(brand), { recursive: true })
  await symlink(join(harness, 'packages/util/brand'), brand, process.platform === 'win32' ? 'junction' : 'dir')
  const logger = resolve(harness, 'vendor/logger-console/src/index.ts').replaceAll('\\', '/')
  await writeFile(join(smokeHome, 'smoke-logging.yml'), `- insert:\n    - id: api-testing-fixture\n      name: ${fixtureName}\n    - id: workloom-smoke-logger\n      name: ${JSON.stringify(logger)}\n      config:\n        colors: false\n        levels: { default: 3 }\n`)
}

/** Start the isolated server and resolve its tokenized URL. */
async function startServer() {
  const log = createWriteStream(logPath, { flags: 'w' })
  const child = spawn(process.execPath, [
    '--import', 'tsx/esm', 'apps/cli/src/bin.ts',
    '--profile', smokeProfile, '--patch', resolve(smokeHome, 'smoke-logging.yml'),
    '--port', String(port), '--no-open',
  ], {
    cwd: harness,
    env: { ...process.env, DSH_HOME: smokeHome, DSH_PROFILE: smokeProfile },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  const onData = (chunk) => {
    const text = String(chunk)
    output += text
    log.write(text.replace(/(token=)[A-Za-z0-9_-]+/gu, '$1[redacted]'))
  }
  child.stdout.on('data', onData)
  child.stderr.on('data', onData)
  const deadline = Date.now() + 90_000
  while (Date.now() < deadline) {
    const match = /http:\/\/127\.0\.0\.1:\d+\/\?token=[A-Za-z0-9_-]+/u.exec(output)
    if (match !== null) return { child, url: match[0] }
    if (child.exitCode !== null) throw new Error(`server exited ${String(child.exitCode)}\n${output.slice(-2000)}`)
    await new Promise(resolvePromise => setTimeout(resolvePromise, 200))
  }
  child.kill('SIGTERM')
  throw new Error(`server did not print a token within 90s (exitCode=${String(child.exitCode)})\n${output.slice(-4000)}`)
}

/** Call one owner-authenticated Loom Remote method through the real gateway. */
async function remoteCall(cookie, method, args) {
  const response = await fetch(`http://127.0.0.1:${String(port)}/api/loom/${method}`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify({
      type: 'client-request',
      rpcId: `smoke-${method}-${Date.now()}`,
      method: `loom/${method}`,
      payload: { args },
    }),
  })
  const responseText = await response.text()
  let body
  try {
    body = JSON.parse(responseText)
  } catch {
    throw new Error(`${method} returned HTTP ${String(response.status)}: ${responseText}`)
  }
  if (response.status !== 200 || body.result?.ok !== true) {
    throw new Error(`${method} failed: ${JSON.stringify(body)}`)
  }
  console.log(`[loom] ${method}: ${JSON.stringify(body.result.value)}`)
  return body.result.value
}

async function createSmokeBinding(call) {
  const repo = join(smokeHome, 'smoke-repo')
  const workspacePath = join(smokeHome, 'workspace')
  await exec('git', ['init', '--quiet', repo])
  await writeFile(join(repo, 'README.md'), 'Workloom runtime smoke\n')
  await exec('git', ['-C', repo, 'add', 'README.md'])
  await exec('git', ['-C', repo, '-c', 'user.name=Loom Smoke', '-c', 'user.email=loom@example.invalid', 'commit', '-qm', 'initial'])
  const project = await call('createProject', { name: 'API testing smoke', sources: [{ id: 'smoke', repo, path: 'smoke' }], modules: [] })
  const version = await call('createVersion', { projectId: project.id, name: 'smoke', sources: [{ sourceId: 'smoke', ref: 'HEAD' }] })
  const lock = await call('generateLock', { versionId: version.id })
  const task = await call('createTask', { versionId: version.id, title: 'API testing smoke' })
  const workspace = await call('prepareWorkspace', { path: workspacePath, versionId: version.id, lockId: lock.id, branches: { smoke: 'loom/smoke/runtime' } })
  await call('startAttempt', { taskId: task.id, workspaceId: workspace.id })
  for (const sessionId of [smokeQueuedSession, smokePassedSession]) {
    await call('attachSession', { taskId: task.id, sessionId })
  }
  return task.id
}

/** Exercise the Host-side api-testing Extension through the real Remote gateway. */
async function checkExtensionSmoke(url) {
  const login = await fetch(url, { redirect: 'manual' })
  const setCookie = login.headers.get('set-cookie')
  if (setCookie === null) throw new Error('token login did not provide an authenticated cookie')
  const cookie = setCookie.split(';', 1)[0]
  const taskId = await createSmokeBinding((method, request) => remoteCall(cookie, method, { request }))
  const extensionId = 'api-testing'
  const methods = await remoteCall(cookie, 'extensions', {})
  if (!methods.some(entry => entry.extensionId === extensionId)) throw new Error('fixture not registered')
  const invoke = async (sessionId, method, input, ownerTask = taskId) => {
    const result = await remoteCall(cookie, 'callExtension', { request: {
      sessionId, taskId: ownerTask, extensionId, method, input: JSON.stringify(input),
    } })
    return JSON.parse(result.value)
  }
  await remoteCall(cookie, 'setExtensionEnabled', { request: { taskId, extensionId, enabled: true } })
  const run = await invoke(smokeQueuedSession, 'api-testing.create-run', { caseName: 'runtime-smoke' })
  const read = await invoke(smokePassedSession, 'api-testing.get-run', { runId: run.runId })
  if (run.status !== 'queued' || typeof run.runId !== 'string' || read.runId !== run.runId || read.caseName !== run.caseName) throw new Error('fixture create/get mismatch')
  await assert.rejects(() => invoke(smokeQueuedSession, 'api-testing.get-run', { runId: run.runId }, 'wrong-task'), /extension_binding_required/u)
  await remoteCall(cookie, 'setExtensionEnabled', { request: { taskId, extensionId, enabled: false } })
  await assert.rejects(() => invoke(smokeQueuedSession, 'api-testing.get-run', { runId: run.runId }), /extension_disabled/u)
  console.log('runtime: loaded fixture, create/get, binding rejection and disabled policy verified')
}

/** Basic HTTP checks before the browser-level check. */
async function checkHttp(url) {
  const rootResponse = await fetch(`http://127.0.0.1:${String(port)}/`, { redirect: 'manual' })
  if (rootResponse.status !== 401) throw new Error(`unauthenticated page returned ${String(rootResponse.status)}`)
  const tokenResponse = await fetch(url, { redirect: 'manual' })
  if (tokenResponse.status !== 303 && tokenResponse.status !== 302) throw new Error(`token login returned ${String(tokenResponse.status)}`)
}

class Cdp {
  constructor(socketUrl) {
    this.socket = new WebSocket(socketUrl)
    this.nextId = 0
    this.pending = new Map()
    this.events = []
    this.socket.onmessage = (event) => {
      const message = JSON.parse(String(event.data))
      if (message.id !== undefined && this.pending.has(message.id)) {
        const pending = this.pending.get(message.id)
        this.pending.delete(message.id)
        if (message.error !== undefined) pending.reject(new Error(JSON.stringify(message.error)))
        else pending.resolve(message.result)
      } else if (message.method !== undefined) {
        this.events.push(message)
      }
    }
  }

  async open() {
    await new Promise((resolvePromise, reject) => {
      this.socket.onopen = resolvePromise
      this.socket.onerror = reject
    })
  }

  send(method, params = {}) {
    const id = ++this.nextId
    return new Promise((resolvePromise, reject) => {
      this.pending.set(id, { resolve: resolvePromise, reject })
      this.socket.send(JSON.stringify({ id, method, params }))
    })
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    return result.result?.value
  }

  close() { this.socket.close() }
}

/** Exercise the real Workloom panel when Chrome is available. */
async function checkBrowser(url) {
  let chrome
  try {
    let launchError
    chrome = spawn(chromePath, [
      '--headless=new', '--no-sandbox', '--disable-gpu',
      `--remote-debugging-port=${String(cdpPort)}`,
      `--user-data-dir=${join(smokeHome, 'chrome')}`,
      '--window-size=1400,857', url,
    ], { stdio: 'ignore' })
    chrome.once('error', error => { launchError = error })
    const deadline = Date.now() + 15_000
    let target
    while (Date.now() < deadline) {
      if (launchError !== undefined) {
        if (launchError.code === 'ENOENT') {
          console.log('browser: skipped (set CHROME_PATH to enable UI smoke)')
          return false
        }
        throw launchError
      }
      try {
        const targets = await (await fetch(`http://127.0.0.1:${String(cdpPort)}/json/list`)).json()
        target = targets.find(entry => entry.type === 'page')
        if (target !== undefined) break
      } catch { /* Chrome is still starting. */ }
      await new Promise(resolvePromise => setTimeout(resolvePromise, 250))
    }
    if (target === undefined) throw new Error('Chrome DevTools target did not appear')
    const cdp = new Cdp(target.webSocketDebuggerUrl)
    await cdp.open()
    await cdp.send('Runtime.enable')
    await cdp.send('Page.enable')
    await new Promise(resolvePromise => setTimeout(resolvePromise, 3000))
    const clicked = await cdp.evaluate(`(() => {
      const button = [...document.querySelectorAll('button')].find((candidate) => (candidate.innerText || '').trim() === 'Workloom')
      button?.click()
      return button !== undefined
    })()`)
    if (!clicked) throw new Error('Workloom entry was not found')
    await new Promise(resolvePromise => setTimeout(resolvePromise, 1200))
    if (!(await cdp.evaluate(`document.querySelector('.loom-topbar') !== null`))) throw new Error('Workloom topbar did not render')
    await cdp.evaluate(`document.querySelector('.loom-top-new')?.click()`)
    await new Promise(resolvePromise => setTimeout(resolvePromise, 250))
    if (!(await cdp.evaluate(`document.querySelector('[role="menu"]') !== null`))) throw new Error('New menu did not open')
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 900, y: 650, button: 'left', clickCount: 1 })
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 900, y: 650, button: 'left', clickCount: 1 })
    await new Promise(resolvePromise => setTimeout(resolvePromise, 250))
    if (await cdp.evaluate(`document.querySelector('[role="menu"]') !== null`)) throw new Error('New menu did not close on outside click')
    const exceptions = cdp.events.filter(event => event.method === 'Runtime.exceptionThrown')
    if (exceptions.length > 0) throw new Error(`page exception: ${JSON.stringify(exceptions[0])}`)
    cdp.close()
    console.log('browser: Workloom rendered, New menu opened and closed')
    return true
  } catch (error) {
    if (error?.code === 'ENOENT') {
      console.log('browser: skipped (set CHROME_PATH to enable UI smoke)')
      return false
    }
    throw error
  } finally {
    chrome?.kill('SIGTERM')
  }
}

async function main() {
  await assertPortFree()
  console.log('1/6 typecheck')
  if (process.env.SMOKE_SKIP_CHECKS !== '1') await run(pnpmCommand, ['run', 'typecheck'])
  console.log('2/6 tests')
  if (process.env.SMOKE_SKIP_CHECKS !== '1') await runTestCheck()
  console.log('3/6 generate and build')
  await run(pnpmCommand, ['run', 'generate'])
  await run(pnpmCommand, ['run', 'build'])
  console.log('4/6 stage')
  await run(process.execPath, ['scripts/stage.mjs', harness, dist], false)
  console.log('5/6 prepare profile')
  await prepareProfile()
  console.log(`6/6 verify port ${port}; log: ${logPath}`)
  const { child, url } = await startServer()
  try {
    await checkHttp(url)
    await checkExtensionSmoke(url)
    await checkBrowser(url)
    console.log('smoke passed')
  } finally {
    child.kill('SIGTERM')
    await new Promise(resolvePromise => setTimeout(resolvePromise, 500))
    if (child.exitCode === null) child.kill('SIGKILL')
  }
}

main().catch((error) => {
  console.error(`smoke failed: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
})
