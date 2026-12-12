/**
 * Exercise the dev-flow requirement stage on an isolated DSH instance.
 *
 * Uses a fresh DSH_HOME, a dedicated `devflow-smoke` profile and port 3091.
 * Never touches the user's 50929/3080/3099 instances.
 */
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const workspace = resolve(root, '../..')
const harness = process.env.DSH_HARNESS ?? resolve(workspace, 'dsh-harness/deepseek-harness')
const scratch = resolve(process.env.DEVFLOW_SMOKE_HOME ?? join(root, '.smoke-devflow'))
await mkdir(scratch, { recursive: true })
const smokeHome = await mkdtemp(join(scratch, 'run-'))
const profile = 'devflow-smoke'
const port = Number(process.env.DEVFLOW_SMOKE_PORT ?? 3091)
const dist = join(root, 'dist-local')

async function run(command, args, shell = process.platform === 'win32') {
  try {
    await exec(command, args, { cwd: root, env: process.env, maxBuffer: 16 * 1024 * 1024, shell })
  } catch (error) {
    const detail = [error.stdout, error.stderr].filter(value => typeof value === 'string' && value.length > 0).join('\n')
    throw new Error(`${command} ${args.join(' ')} failed${detail === '' ? '' : `\n${detail}`}`, { cause: error })
  }
}

async function assertPortFree() {
  await new Promise((resolvePromise, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => server.close(resolvePromise))
  })
}

async function buildAndStage() {
  if (process.env.DEVFLOW_SMOKE_SKIP_BUILD === '1') return
  await run('pnpm', ['run', 'generate'])
  await run('pnpm', ['run', 'build'])
  await run(process.execPath, ['scripts/stage.mjs', harness, dist], false)
}

async function prepareProfile() {
  const profileDir = join(smokeHome, 'profiles', profile)
  const modules = join(profileDir, 'node_modules')
  await mkdir(modules, { recursive: true })
  await writeFile(join(profileDir, 'package.json'), JSON.stringify({
    name: 'dsh-profile-devflow-smoke',
    private: true,
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', 'dsh-workloom'] } },
  }))
  await writeFile(join(profileDir, 'cordis.yml'), '[]\n')
  await writeFile(join(profileDir, 'cordis.patch.yml'), '[]\n')
  const link = process.platform === 'win32' ? 'junction' : 'dir'
  await symlink(dist, join(modules, 'dsh-workloom'), link)
}

async function startServer() {
  const child = spawn(process.execPath, [
    '--import', 'tsx/esm', 'apps/cli/src/bin.ts',
    '--profile', profile, '--port', String(port), '--no-open',
  ], {
    cwd: harness,
    env: { ...process.env, DSH_HOME: smokeHome, DSH_PROFILE: profile },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  const onData = (chunk) => { output += String(chunk) }
  child.stdout.on('data', onData)
  child.stderr.on('data', onData)
  const deadline = Date.now() + 90_000
  while (Date.now() < deadline) {
    const match = /http:\/\/127\.0\.0\.1:\d+\/\?token=[A-Za-z0-9_-]+/u.exec(output)
    if (match !== null) return { child, url: match[0], output: () => output }
    if (child.exitCode !== null) throw new Error(`server exited ${String(child.exitCode)}\n${output.slice(-4000)}`)
    await new Promise(resolvePromise => setTimeout(resolvePromise, 200))
  }
  child.kill('SIGTERM')
  throw new Error(`server did not print a token within 90s\n${output.slice(-6000)}`)
}

async function remoteCall(cookie, method, args, service = 'loom') {
  const response = await fetch(`http://127.0.0.1:${String(port)}/api/${service}/${method}`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify({
      type: 'client-request',
      rpcId: `devflow-${service}-${method}-${String(Date.now())}`,
      method: `${service}/${method}`,
      payload: { args },
    }),
  })
  const text = await response.text()
  let body
  try {
    body = JSON.parse(text)
  } catch {
    throw new Error(`${method} returned HTTP ${String(response.status)}: ${text}`)
  }
  if (response.status !== 200 || body.result?.ok !== true) {
    throw new Error(`${method} failed: ${JSON.stringify(body)}`)
  }
  return body.result.value
}

async function createBinding(call, suffix) {
  const repo = join(smokeHome, `repo-${suffix}`)
  const workspacePath = join(smokeHome, `workspace-${suffix}`)
  await mkdir(repo)
  await run('git', ['init', '--quiet', repo], false)
  await writeFile(join(repo, 'README.md'), 'dev-flow smoke\n')
  await run('git', ['-C', repo, 'add', 'README.md'], false)
  await run('git', ['-C', repo, '-c', 'user.name=Loom Smoke', '-c', 'user.email=loom@example.invalid', 'commit', '-qm', 'initial'], false)
  const project = await call('createProject', { request: { name: `dev-flow ${suffix}`, sources: [{ id: 'web', repo, path: 'web' }], modules: [] } })
  const version = await call('createVersion', { request: { projectId: project.id, name: `v-${suffix}`, sources: [{ sourceId: 'web', ref: 'HEAD' }] } })
  const lock = await call('generateLock', { request: { versionId: version.id } })
  const workspace = await call('prepareWorkspace', {
    request: { path: workspacePath, versionId: version.id, lockId: lock.id, branches: { web: `loom/${suffix}/devflow` } },
  })
  const task = await call('createTask', {
    request: {
      versionId: version.id,
      title: `Task ${suffix}`,
      agentPreset: 'dev-flow-standard',
      flow: {
        presetId: 'dev-flow-standard',
        stages: [{ extensionId: 'requirement', gate: { kind: 'human' } }],
      },
    },
  })
  await call('startAttempt', { request: { taskId: task.id, workspaceId: workspace.id } })
  const sessionId = `devflow-session-${suffix}`
  await call('attachSession', { request: { taskId: task.id, sessionId } })
  return { task, sessionId }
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

async function checkBrowser(url) {
  const chromePath = process.env.CHROME_PATH ?? (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined)
  if (chromePath === undefined) {
    console.log('browser: skipped (no Chrome path)')
    return
  }
  const cdpPort = Number(process.env.DEVFLOW_SMOKE_CDP_PORT ?? 9226)
  let chrome
  try {
    chrome = spawn(chromePath, [
      '--headless=new', '--no-sandbox', '--disable-gpu',
      `--remote-debugging-port=${String(cdpPort)}`,
      `--user-data-dir=${join(smokeHome, 'chrome')}`,
      '--window-size=1440,900', url,
    ], { stdio: 'ignore' })
    const deadline = Date.now() + 20_000
    let target
    while (Date.now() < deadline) {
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
    const entry = await cdp.evaluate(`(() => {
      const button = [...document.querySelectorAll('button')].find((candidate) => (candidate.innerText || '').trim() === 'Workloom')
      button?.click()
      return button !== undefined
    })()`)
    if (!entry) throw new Error('Workloom entry was not found')
    await new Promise(resolvePromise => setTimeout(resolvePromise, 1500))
    if (!(await cdp.evaluate(`document.querySelector('.loom-topbar') !== null`))) throw new Error('Workloom topbar did not render')
    const opened = await cdp.evaluate(`(() => {
      const button = [...document.querySelectorAll('button')].find((candidate) => (candidate.innerText || '').includes('Task review'))
      button?.click()
      return button !== undefined
    })()`)
    if (!opened) throw new Error('pending approval task was not found in the sidebar')
    await new Promise(resolvePromise => setTimeout(resolvePromise, 1200))
    const body = await cdp.evaluate('document.body.innerText')
    if (await cdp.evaluate(`document.querySelector('[data-status]') === null`)) throw new Error('stage stepper did not render')
    for (const text of ['需求可验证', '背景']) {
      if (!String(body).includes(text)) throw new Error(`task detail is missing: ${text}`)
    }
    const openedSettings = await cdp.evaluate(`(() => {
      const button = document.querySelector('[aria-label="Settings"], [aria-label="设置"]')
      button?.click()
      return button !== null
    })()`)
    if (!openedSettings) throw new Error('settings entry was not found')
    await new Promise(resolvePromise => setTimeout(resolvePromise, 2500))
    const settingsBody = String(await cdp.evaluate('document.body.innerText'))
    const settingsExceptions = cdp.events.filter(event => event.method === 'Runtime.exceptionThrown')
    const titlePresent = settingsBody.includes('Dev profiles') || settingsBody.includes('开发规范')
    const libraryPresent = settingsBody.includes('builtin-default') && settingsBody.includes('内置默认规范')
    if (!titlePresent || !libraryPresent) {
      throw new Error(`dev profiles section missing (title=${String(titlePresent)}, library=${String(libraryPresent)})\nbody=${settingsBody.slice(-2500)}\nexceptions=${JSON.stringify(settingsExceptions).slice(0, 1500)}`)
    }
    const openedBindings = await cdp.evaluate(`(() => {
      const button = [...document.querySelectorAll('button')].find((candidate) => {
        const label = (candidate.innerText || '').trim()
        return label === '项目绑定' || label === 'Project bindings'
      })
      button?.click()
      return button !== undefined
    })()`)
    if (!openedBindings) throw new Error('project bindings tab was not found')
    await new Promise(resolvePromise => setTimeout(resolvePromise, 1500))
    const bindingBody = String(await cdp.evaluate('document.body.innerText'))
    const projectVisible = ['dev-flow approve', 'dev-flow reject', 'dev-flow review']
      .some(name => bindingBody.includes(name))
    const actionVisible = bindingBody.includes('编辑绑定') || bindingBody.includes('Edit binding')
    if (!projectVisible || !actionVisible) {
      throw new Error(`binding overview missing (project=${String(projectVisible)}, action=${String(actionVisible)})\nbody=${bindingBody.slice(-2500)}`)
    }
    const exceptions = cdp.events.filter(event => event.method === 'Runtime.exceptionThrown')
    if (exceptions.length > 0) throw new Error(`page exception: ${JSON.stringify(exceptions[0])}`)
    cdp.close()
    console.log('browser: pending approval card, dev profiles section and binding overview rendered')
  } catch (error) {
    if (error?.code === 'ENOENT') {
      console.log('browser: skipped (Chrome binary is unavailable)')
      return
    }
    throw error
  } finally {
    chrome?.kill('SIGTERM')
  }
}

async function createCodeEvidenceCase(call, callProfile) {
  const suffix = 'code-evidence'
  const repo = join(smokeHome, `repo-${suffix}`)
  const workspacePath = join(smokeHome, `workspace-${suffix}`)
  const profile = await callProfile('saveProfile', {
    request: {
      name: 'Smoke code evidence',
      description: 'code stage runs a configured command',
      scope: 'shared',
      stages: {
        code: {
          playbook: {
            extensionId: 'code',
            goal: '证明 code 阶段真的执行了项目命令',
            instructions: '',
            doneCriteria: [],
            outputs: [
              { id: 'change', label: '改动', required: true, description: '' },
              { id: 'tests', label: '测试', required: true, description: '' },
              { id: 'checks', label: '验证', required: true, description: '' },
              { id: 'scope', label: '影响', required: true, description: '' },
            ],
          },
          checks: [{ id: 'checks', label: '命令已执行' }],
          requiredInputs: [],
          commands: { test: 'node -e "process.exit(7)"' },
          references: [],
          examples: [],
          updatedAt: new Date().toISOString(),
        },
      },
      expectedRevision: '',
    },
  })
  const profileId = profile.view.profile.id
  await mkdir(repo)
  await run('git', ['init', '--quiet', repo], false)
  await writeFile(join(repo, 'README.md'), 'dev-flow code evidence\n')
  await run('git', ['-C', repo, 'add', 'README.md'], false)
  await run('git', ['-C', repo, '-c', 'user.name=Loom Smoke', '-c', 'user.email=loom@example.invalid', 'commit', '-qm', 'initial'], false)
  const project = await call('createProject', { request: { name: `dev-flow ${suffix}`, sources: [{ id: 'web', repo, path: 'web' }], modules: [] } })
  const version = await call('createVersion', { request: { projectId: project.id, name: `v-${suffix}`, sources: [{ sourceId: 'web', ref: 'HEAD' }] } })
  const lock = await call('generateLock', { request: { versionId: version.id } })
  const workspace = await call('prepareWorkspace', {
    request: { path: workspacePath, versionId: version.id, lockId: lock.id, branches: { web: `loom/${suffix}/devflow` } },
  })
  const rows = await callProfile('bindings', { projectIds: [project.id] })
  await callProfile('saveBinding', {
    request: {
      projectId: project.id,
      profileRefs: [{ profileId }],
      expectedRevision: rows[0].revision,
    },
  })
  const task = await call('createTask', {
    request: {
      versionId: version.id,
      title: `Task ${suffix}`,
      agentPreset: 'dev-flow-standard',
      flow: {
        presetId: 'dev-flow-standard',
        stages: [{ extensionId: 'code', gate: { kind: 'human' } }],
      },
    },
  })
  await call('startAttempt', { request: { taskId: task.id, workspaceId: workspace.id } })
  const sessionId = `devflow-session-${suffix}`
  await call('attachSession', { request: { taskId: task.id, sessionId } })
  return { task, sessionId }
}

const CONTENT = ['## 背景', '结算。', '', '## 目标', '用户可以提交订单。', '', '## 边界', '不做退款。', '', '## 验收标准', '- 订单可提交', '- 状态可查询'].join('\n')

async function main() {
  await assertPortFree()
  console.log('1/6 build and stage')
  await buildAndStage()
  console.log('2/6 prepare isolated profile')
  await prepareProfile()
  console.log(`3/6 start isolated instance on ${String(port)}`)
  const { child, url } = await startServer()
  try {
    const login = await fetch(url, { redirect: 'manual' })
    const setCookie = login.headers.get('set-cookie')
    if (setCookie === null) throw new Error('token login did not provide an authenticated cookie')
    const cookie = setCookie.split(';', 1)[0]
    const call = (method, args = {}) => remoteCall(cookie, method, args)
    const callProfile = (method, args = {}) => remoteCall(cookie, method, args, 'loomDevProfiles')
    console.log('4/6 extension inventory')
    const extensions = await call('extensions')
    const requirement = extensions.find(entry => entry.extensionId === 'requirement')
    assert.equal(requirement?.defaultEnabled, true)
    assert.equal(Object.hasOwn(requirement ?? {}, 'gateChecks'), false)
    const ouroboros = extensions.find(entry => entry.extensionId === 'ouroboros')
    assert.equal(ouroboros?.defaultEnabled, true)
    for (const extensionId of ['design', 'code', 'test', 'accept', 'delivery']) {
      const stage = extensions.find(entry => entry.extensionId === extensionId)
      assert.equal(stage !== undefined, true, `${extensionId} extension missing`)
    }
    console.log('5/6 approve path')
    const first = await createBinding(call, 'approve')
    const taskId = first.task.id
    const submit = await call('callExtension', {
      request: {
        sessionId: first.sessionId, taskId, extensionId: 'requirement',
        method: 'requirement.submit', input: JSON.stringify({ content: CONTENT }),
      },
    })
    const submitted = JSON.parse(submit.value)
    assert.equal(submitted.externalRef, `loom:${taskId}/requirement`)
    const check = await call('callExtension', {
      request: {
        sessionId: first.sessionId, taskId, extensionId: 'requirement',
        method: 'requirement.check', input: JSON.stringify({ content: CONTENT }),
      },
    })
    assert.equal(JSON.parse(check.value).ok, true)
    const review = await call('stageAction', { request: { taskId, action: 'request_review' } })
    assert.equal(review.status, 'running')
    assert.equal(review.flowState.stages[0].status, 'awaiting_review')
    assert.deepEqual(review.flowState.stages[0].gate.checks.map(item => item.id), ['verifiable', 'scope', 'acceptance'])
    const approved = await call('stageAction', { request: { taskId, action: 'approve' } })
    assert.equal(approved.status, 'completed')
    assert.equal(approved.flowState.stages[0].completionBasis, 'user')
    console.log('6/6 reject path')
    const second = await createBinding(call, 'reject')
    const secondTaskId = second.task.id
    await call('callExtension', {
      request: {
        sessionId: second.sessionId, taskId: secondTaskId, extensionId: 'requirement',
        method: 'requirement.submit', input: JSON.stringify({ content: '## 边界\n不做 X' }),
      },
    })
    await call('stageAction', { request: { taskId: secondTaskId, action: 'request_review' } })
    const rejected = await call('stageAction', {
      request: { taskId: secondTaskId, action: 'reject', feedback: '边界不清' },
    })
    assert.equal(rejected.status, 'running')
    assert.equal(rejected.flowState.stages[0].status, 'running')
    assert.equal(rejected.flowState.stages[0].feedback, '边界不清')
    console.log('7/8 code command evidence')
    const codeCase = await createCodeEvidenceCase(call, callProfile)
    const codeContent = [
      '## 改动', '- README.md',
      '## 测试', '- smoke command',
      '## 验证', 'pnpm test (simulated): exit 7',
      '## 影响', 'none',
    ].join('\n')
    await call('callExtension', {
      request: {
        sessionId: codeCase.sessionId,
        taskId: codeCase.task.id,
        extensionId: 'code',
        method: 'code.submit',
        input: JSON.stringify({ content: codeContent }),
      },
    })
    const codeCheck = await call('callExtension', {
      request: {
        sessionId: codeCase.sessionId,
        taskId: codeCase.task.id,
        extensionId: 'code',
        method: 'code.check',
        input: JSON.stringify({ content: codeContent }),
      },
    })
    const codeResult = JSON.parse(codeCheck.value)
    assert.equal(codeResult.ok, false)
    assert.equal(codeResult.failures[0].id, 'command_test')
    assert.match(codeResult.failures[0].message, /exit 7/u)
    console.log('8/8 pending approval browser check')
    const third = await createBinding(call, 'review')
    await call('callExtension', {
      request: {
        sessionId: third.sessionId, taskId: third.task.id, extensionId: 'requirement',
        method: 'requirement.submit', input: JSON.stringify({ content: CONTENT }),
      },
    })
    await call('stageAction', { request: { taskId: third.task.id, action: 'request_review' } })
    await checkBrowser(url)
    console.log('devflow smoke passed')
  } finally {
    child.kill('SIGTERM')
    await new Promise(resolvePromise => setTimeout(resolvePromise, 500))
    if (child.exitCode === null) child.kill('SIGKILL')
  }
}

main().catch((error) => {
  console.error(`devflow smoke failed: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
})
