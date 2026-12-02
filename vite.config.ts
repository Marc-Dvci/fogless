import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

function fingerprint(paths: string[]) {
  const hash = createHash('sha256')
  for (const path of paths) {
    hash.update(path + '\0')
    hash.update(readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n') + '\0')
  }
  return hash.digest('hex')
}

export default defineConfig({
  base: './',
  plugins: [react()],
  define: {
    __FLIGHT_PLAN_BUILD__: JSON.stringify({
      rules: fingerprint(['src/core/rules.ts', 'src/core/repair.ts', 'src/core/plan.ts', 'src/core/search.worker.ts']),
      catalog: fingerprint(['src/core/patch.ts', 'src/data/catalog.json', 'src/data/patches.json', 'src/data/capabilities.json']),
      scouting: fingerprint(['src/core/scouting.ts', 'src/core/rolePriors.ts', 'src/data/scout.json', 'src/data/policy.json', 'src/data/role-priors.json']),
    }),
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    testTimeout: 5000,
    coverage: {
      include: ['src/core/rules.ts', 'src/core/repair.ts', 'src/core/scouting.ts'],
      thresholds: { lines: 80, branches: 70 },
    },
  },
})
