import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  base: './',
  plugins: [react()],
  worker: { format: 'es' },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    testTimeout: 20000,
    coverage: {
      include: ['src/core/**/*.ts'],
      exclude: ['src/core/outlook.worker.ts', 'src/core/pack.ts'],
      thresholds: { lines: 85, branches: 75 },
    },
  },
})
