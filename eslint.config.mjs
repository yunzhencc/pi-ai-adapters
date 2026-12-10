import antfu from '@antfu/eslint-config'

export default antfu({
  type: 'lib',
  pnpm: true,
  antislop: true,
  ignores: [
    'dist/**',
    'example/src/styles.css',
    'example/src/routeTree.gen.ts',

    '**/.eslintcache',
  ],
})
