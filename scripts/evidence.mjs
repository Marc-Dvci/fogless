import { chromium } from '@playwright/test'
import { spawn } from 'node:child_process'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { cpus } from 'node:os'

const port = 4182
const url = `http://127.0.0.1:${port}/?game=4`
const preview = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { stdio: 'ignore' })
const output = '.submission/gallery'

const button = (page, name) => page.getByRole('button', { name, exact: true })
async function load(page) {
  await page.goto(url)
  await page.locator('#workspace[data-search-state=settled]').waitFor()
}

async function transaction(page, control) {
  const handle = await control.elementHandle()
  return page.evaluate(async element => {
    const root = document.querySelector('#workspace')
    const before = root.dataset.revision
    const start = performance.now()
    let feedback = null
    let first = null
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { observer.disconnect(); reject(new Error('A draft edit did not settle.')) }, 3000)
      const observer = new MutationObserver(() => {
        if (root.dataset.revision === before) return
        const now = performance.now() - start
        if (feedback === null) feedback = now
        if (first === null && root.querySelector('.branch')) first = now
        if (root.dataset.searchState === 'settled') {
          clearTimeout(timer)
          observer.disconnect()
          resolve({ feedback, first, final: now })
        }
      })
      observer.observe(root, { subtree: true, childList: true, attributes: true })
      element.click()
    })
  }, handle)
}

const p95 = values => {
  const sorted = values.slice().sort((a, b) => a - b)
  return sorted.length ? Number(sorted[Math.ceil(sorted.length * .95) - 1].toFixed(2)) : null
}

async function prepareOpening(page) {
  const download = page.waitForEvent('download')
  await button(page, 'Download scenario').click()
  const recorded = await download
  const example = JSON.parse(await readFile(await recorded.path(), 'utf8'))
  example.source = 'manual'
  example.series.games = [{ ...example.series.games[0], actions: [], winner: null }]
  example.plan.targetGame = 1
  example.plan.reserves = example.plan.reserves.map(reserve => ({ ...reserve, game: 2 }))
  for (const pool of Object.values(example.plan.pools)) {
    for (const item of pool) if (item.games) item.games = item.games.map(game => game - 3)
  }
  await page.getByLabel('Scenario JSON file').setInputFiles({
    name: 'opening-audit.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(example)),
  })
  await page.getByText('Scenario imported.', { exact: true }).waitFor()
  await page.locator('#workspace[data-search-state=settled]').waitFor()
}

async function screenshot(page, name) {
  await page.locator('#workspace[data-search-state=settled]').waitFor()
  await page.screenshot({ path: `${output}/${name}.png`, animations: 'disabled' })
}

async function handoffWalkthrough(browser) {
  const expected = ['Renekton', 'Wukong', 'Aurora', 'Yunara', 'Braum']
  const runs = []
  for (let trial = 0; trial < 3; trial++) {
    const coach = await browser.newContext({ viewport: { width: 1366, height: 768 } })
    const page = await coach.newPage()
    await load(page)
    const started = performance.now()
    await page.getByRole('textbox', { name: 'Search champions' }).fill('Karma')
    await button(page, 'Commit ban').click()
    await page.getByRole('button', { name: /Open Braum.*1 change/ }).waitFor()
    await button(page, 'Pin this line').click()
    await button(page, 'Open brief').click()
    const transfer = page.waitForEvent('download')
    await button(page, 'Export scenario').click()
    const file = await (await transfer).path()
    const elapsed = Number((performance.now() - started).toFixed(1))

    const recipient = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const fresh = await recipient.newPage()
    await load(fresh)
    await fresh.getByLabel('Scenario JSON file').setInputFiles(file)
    await fresh.getByText('Scenario imported.', { exact: true }).waitFor()
    await button(fresh, 'Open brief').click()
    await fresh.getByRole('heading', { name: 'Open Braum' }).waitFor()
    const assignments = await fresh.locator('.brief-paper tbody tr td:first-of-type').allTextContents()
    if (JSON.stringify(assignments) !== JSON.stringify(expected)) throw new Error('The receiving browser rebuilt different role assignments.')
    await fresh.getByText(/If the series reaches Game 5.*Renata Glasc/).waitFor()
    runs.push({ exportMs: elapsed, assignments: assignments.length, reserveRestored: true })
    await recipient.close()
    await coach.close()
  }
  await writeFile('docs/handoff-audit.json', JSON.stringify({
    method: 'Playwright scripted local developer walkthrough', tasks: runs.length, results: runs,
  }, null, 2) + '\n')
}

try {
  let listening = false
  for (let attempt = 0; attempt < 75; attempt++) {
    listening = await fetch(url).then(response => response.ok).catch(() => false)
    if (listening) break
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  if (!listening) throw new Error('Production preview did not start.')
  const browser = await chromium.launch()
  try {
    const cold = []
    for (let index = 0; index < 5; index++) {
      const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, serviceWorkers: 'block' })
      const page = await context.newPage()
      const cdp = await context.newCDPSession(page)
      await cdp.send('Network.enable')
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
      await cdp.send('Network.emulateNetworkConditions', {
        offline: false, latency: 70, downloadThroughput: 10_000_000 / 8, uploadThroughput: 3_000_000 / 8,
        connectionType: 'cellular4g',
      })
      await page.goto(url, { waitUntil: 'commit' })
      await page.getByRole('button', { name: /Open Karma/ }).first().waitFor()
      cold.push(await page.evaluate(() => performance.now()))
      await context.close()
    }

    const edits = []
    for (const phase of ['opening', 'late']) {
      const context = await browser.newContext({ viewport: { width: 1366, height: 768 } })
      const page = await context.newPage()
      await load(page)
      if (phase === 'opening') await prepareOpening(page)
      for (let index = 0; index < 25; index++) {
        await page.getByRole('textbox', { name: 'Search champions' }).fill('Karma')
        edits.push({ phase, ...await transaction(page, button(page, 'Commit ban')) })
        edits.push({ phase, ...await transaction(page, button(page, 'Undo')) })
      }
      await context.close()
    }

    const assets = ['index.html', ...(await readdir('dist/assets')).filter(name => !name.startsWith('history-')).map(name => `assets/${name}`)]
    let bytes = 0
    for (const file of assets) bytes += gzipSync(await readFile(`dist/${file}`)).byteLength
    const rounded = value => Number(value.toFixed(2))
    const result = {
      hardware: cpus()[0].model.trim(), logicalProcessors: cpus().length, browser: browser.version(), viewport: [1366, 768],
      network: { latencyMs: 70, downloadMbps: 10, uploadMbps: 3 },
      coldInteractiveMs: cold.map(rounded), coldP95Ms: p95(cold), initialGzipBytes: bytes,
      edits: edits.length, openingEdits: edits.filter(edit => edit.phase === 'opening').length,
      vetoAndUndoPairs: 50, firstFeasibleSamples: edits.filter(edit => edit.first !== null).length,
      feedbackP95Ms: p95(edits.map(edit => edit.feedback)),
      firstRepairP95Ms: p95(edits.flatMap(edit => edit.first === null ? [] : [edit.first])),
      comparisonP95Ms: p95(edits.map(edit => edit.final)),
    }
    await writeFile('docs/browser-audit.json', JSON.stringify(result, null, 2) + '\n')
    console.log(JSON.stringify(result, null, 2))
    await handoffWalkthrough(browser)

    if (!process.argv.includes('--metrics-only')) {
      await mkdir(output, { recursive: true })
      const gallery = await browser.newContext({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: 2 })
      const page = await gallery.newPage()
      await load(page)
      await screenshot(page, '01-game-four')
      await page.getByRole('textbox', { name: 'Search champions' }).fill('Karma')
      await button(page, 'Commit ban').click()
      await screenshot(page, '02-keep-reserve')
      await page.getByRole('button', { name: /Open Renata Glasc.*2 changes/ }).click()
      await screenshot(page, '03-spend-reserve')
      await button(page, 'Open brief').click()
      await screenshot(page, '04-coach-brief')
      await button(page, 'Prepare').click()
      await screenshot(page, '05-player-pools')
      await button(page, 'Rehearse').click()
      await page.getByRole('button', { name: /Open Braum.*1 change/ }).click()
      await button(page, 'Commit Braum').click()
      await page.getByRole('textbox', { name: 'Search champions' }).fill('Renata Glasc')
      await button(page, 'Commit pick').click()
      await screenshot(page, '06-off-script-reply')
      await button(page, 'Reveal historical line').click()
      await page.getByRole('heading', { name: 'Historical Game 4' }).waitFor()
      await screenshot(page, '07-recorded-draft')
      await page.setContent(await readFile('docs/architecture.svg', 'utf8'))
      await page.addStyleTag({ content: 'body { margin: 0 }' })
      await page.screenshot({ path: `${output}/08-architecture.png` })
      await gallery.close()
    }
  } finally { await browser.close() }
} finally { preview.kill() }
