import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  base: './',
  plugins: [react()],
  test: {
    include: ['tests/unit/**/*.test.ts'],
    testTimeout: 5000,
    coverage: {
      include: ['src/core/rules.ts', 'src/core/repair.ts', 'src/core/scouting.ts'],
      thresholds: { lines: 80, branches: 70 },
    },
  },
})
