import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'adapters',
          include: ['test/**/*.test.ts'],
        },
      },
      './example/vitest.config.ts',
    ],
  },
})
