import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { standardDecoratorPlugin } from './vitest.shared.ts'

const require = createRequire(import.meta.url)

export default defineConfig({
  resolve: { alias: [
    { find: 'react-dom/server', replacement: require.resolve('react-dom/server') },
    { find: 'react-dom/client', replacement: require.resolve('react-dom/client') },
    { find: 'react/jsx-runtime', replacement: require.resolve('react/jsx-runtime') },
    { find: 'react/jsx-dev-runtime', replacement: require.resolve('react/jsx-dev-runtime') },
    { find: /^react$/, replacement: require.resolve('react') },
    // 0.3.0 ships these client packages as dynamic plugin packages whose Node
    // entry is an empty Host face; run their Client sources in Node tests.
    { find: /^@deepseek-ai\/dsh-client-ui-primitives\/client$/, replacement: require.resolve('@deepseek-ai/dsh-client-ui-primitives/src/client/index.ts') },
    { find: /^@deepseek-ai\/dsh-client-ui-slots\/client$/, replacement: require.resolve('@deepseek-ai/dsh-client-ui-slots/src/client/index.ts') },
  ] },
  plugins: [standardDecoratorPlugin()],
  test: {
    root: fileURLToPath(new URL('.', import.meta.url)),
    include: ['tests/**/*.spec.ts'],
    environment: 'node',
    // Published client packages ship CSS Modules and read Harness runtime
    // modules from the Web shell's frozen table; transform them through Vite
    // rather than letting Node resolve them as external ESM.
    server: { deps: { inline: [/@deepseek-ai\//] } },
    testTimeout: process.platform === 'win32' ? 30_000 : 5_000,
    fileParallelism: process.platform !== 'win32',
  },
})
