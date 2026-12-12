import process from 'node:process'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const credentialNames = [
    'QINIU_API_KEY',
    'MODELINK_API_KEY',
    'ARK_API_KEY',
    'VOLCENGINE_API_KEY',
  ]
  const repoEnv = loadEnv(mode, fileURLToPath(new URL('../', import.meta.url)), credentialNames)
  for (const name of [...credentialNames, 'CHAT_MODEL', 'CHAT_DB_PATH']) {
    const value = env[name] || repoEnv[name]
    if (process.env[name] === undefined && value)
      process.env[name] = value
  }
  return {
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    optimizeDeps: {
      exclude: ['@firecrawl/anydoc'],
    },
    ssr: {
      external: ['@firecrawl/anydoc'],
      optimizeDeps: {
        exclude: ['@firecrawl/anydoc'],
      },
    },
    plugins: [
      tailwindcss(),
      tanstackStart(),
      react(),
    ],
  }
})
