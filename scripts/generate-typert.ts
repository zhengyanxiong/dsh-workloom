/** Generate Workloom's Host and Remote artifacts with the Harness Typert compiler. */
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = resolve(import.meta.dirname, '..')
const harness = resolve(process.env.DSH_HARNESS ?? join(root, '..', 'deepseek-harness'))
const generator = join(harness, 'packages/typert/generator/src')
const { WorkspaceTypertGenerator } = await import(pathToFileURL(join(generator, 'workspace.ts')).href)
const { writePackageArtifacts } = await import(pathToFileURL(join(generator, 'artifact-files.ts')).href)

const scratch = join(root, '..', '.loomtmp')
await mkdir(scratch, { recursive: true })
const staging = await mkdtemp(join(scratch, 'workloom-typert-'))

async function json(path: string, value: object): Promise<void> {
  await writeFile(path, `${JSON.stringify(value, undefined, 2)}\n`)
}

try {
  const workloom = join(staging, 'packages', 'dsh-workloom')
  const protocol = join(staging, 'packages', 'typert-protocol')
  await mkdir(workloom, { recursive: true })
  await mkdir(protocol, { recursive: true })
  await cp(join(root, 'src'), join(workloom, 'src'), { recursive: true })
  await cp(join(root, 'package.json'), join(workloom, 'package.json'))
  await cp(join(root, 'tsconfig.base.json'), join(staging, 'tsconfig.base.json'))
  await cp(join(harness, 'packages/typert/protocol/src'), join(protocol, 'src'), { recursive: true })
  await cp(join(harness, 'packages/typert/protocol/package.json'), join(protocol, 'package.json'))
  // The ancestor link is read-only to this script: never write through it.
  await symlink(join(root, 'node_modules'), join(staging, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir')
  await json(join(workloom, 'tsconfig.host.json'), { extends: '../../tsconfig.base.json', include: ['src/index.ts', 'src/types.ts'] })
  await json(join(protocol, 'tsconfig.json'), { extends: '../../tsconfig.base.json', include: ['src'] })
  await json(join(staging, 'tsconfig.host.json'), {
    extends: './tsconfig.base.json',
    compilerOptions: {
      paths: {
        '@deepseek-ai/dsh-typert-protocol': ['./packages/typert-protocol/src/index.ts'],
        '@deepseek-ai/dsh-typert-protocol/types': ['./packages/typert-protocol/src/types.ts'],
        '@deepseek-ai/dsh-typert-protocol/remote-info': ['./packages/typert-protocol/src/remote-info.ts'],
      },
    },
    files: [],
    references: [{ path: './packages/dsh-workloom/tsconfig.host.json' }, { path: './packages/typert-protocol' }],
  })
  const artifacts = new WorkspaceTypertGenerator(staging, { checkDiagnostics: false, rejectBuildOutputs: true })
    .generate(['dsh-workloom'], ['host'])
  if (artifacts.length !== 1 || artifacts[0]?.remote === undefined) {
    throw new Error('generate-typert: expected one Workloom Host artifact with Remote methods; no files written')
  }
  writePackageArtifacts(root, artifacts)
  console.log('dsh-workloom host + remote')
} finally {
  await rm(staging, { recursive: true, force: true })
}
