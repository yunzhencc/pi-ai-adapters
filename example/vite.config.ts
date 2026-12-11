import process from 'node:process'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const repoEnv = loadEnv(mode, fileURLToPath(new URL('../', import.meta.url)), 'QINIU_API_KEY')
  env.QINIU_API_KEY ||= repoEnv.QINIU_API_KEY
  for (const name of ['QINIU_API_KEY', 'CHAT_MODEL', 'CHAT_DB_PATH']) {
    if (process.env[name] === undefined && env[name])
      process.env[name] = env[name]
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
