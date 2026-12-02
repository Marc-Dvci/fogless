import { writeFile } from 'node:fs/promises'
import { cpus } from 'node:os'
import { createServer } from 'vite'

const server = await createServer({ configFile: false, server: { middlewareMode: true, ws: false, watch: null } })
try {
  const { benchmark } = await server.ssrLoadModule('/scripts/audit_search.ts')
  const result = { hardware: cpus()[0].model.trim(), ...benchmark() }
  await writeFile('docs/search-audit.json', JSON.stringify(result, null, 2) + '\n')
  process.stdout.write(JSON.stringify(result, null, 2) + '\n')
} finally {
  await server.close()
}
