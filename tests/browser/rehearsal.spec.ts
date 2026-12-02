import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import type { Plan, PoolEntry, Scenario } from '../../src/core/plan'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function veto(page: Page) {
  await page.getByRole('textbox', { name: 'Search champions' }).fill('Karma')
  await button(page, 'Commit ban').click()
  await expect(page.getByRole('heading', { name: 'Karma was banned' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Open Braum.*1 change.*Renata Glasc/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Open Renata Glasc.*2 changes.*Alistar/ })).toBeVisible()
}

test('historical prefix, cohort switch, keyboard veto, preview, pin, undo and redo', async ({ page }) => {
  await page.goto('/?game=4')
  await expect(page.getByRole('heading', { name: /Cloud9.*2.*1.*FlyQuest/ })).toBeVisible()
  await expect(page.getByText('Cloud9 · Red · First pick', { exact: true })).toBeVisible()
  await expect(page.getByText('30 series lockouts', { exact: true })).toBeVisible()
  const evidence = page.getByRole('complementary', { name: 'Opponent evidence' })
  await expect(evidence.getByText('2/5', { exact: true })).toBeVisible()
  await evidence.getByRole('button', { name: 'G1', exact: true }).click()
  await expect(evidence.getByText('3/12', { exact: true })).toBeVisible()
  const search = page.getByRole('textbox', { name: 'Search champions' })
  await search.fill('Karma')
  await search.press('Enter')
  await expect(page.getByRole('heading', { name: 'Karma was banned' })).toBeVisible()
  await expect(search).toBeFocused()
  await page.getByRole('button', { name: /Open Renata Glasc.*2 changes.*Alistar/ }).click()
  await button(page, 'Pin this line').click()
  await expect(button(page, 'Unpin line')).toBeVisible()
  await page.getByRole('button', { name: /Open Braum.*1 change.*Renata Glasc/ }).click()
  await expect(page.getByRole('button', { name: /Open Renata Glasc.*Pinned/ })).toBeVisible()
  await button(page, 'Undo').click()
  await expect(button(page, 'Pin this line')).toBeVisible()
  await button(page, 'Redo').click()
  await expect(button(page, 'Unpin line')).toBeVisible()
  await button(page, 'Undo').click()
  await button(page, 'Undo').click()
  await expect(page.getByRole('heading', { name: 'FlyQuest to ban' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Karma was banned' })).toHaveCount(0)
})

test('unexpected opponent reply breaks a protected reserve and a coach can relax it', async ({ page }) => {
  await page.goto('/')
  await veto(page)
  await button(page, 'Commit Braum').click()
  await expect(page.getByRole('heading', { name: 'FlyQuest to pick' })).toBeVisible()
  await page.getByRole('textbox', { name: 'Search champions' }).fill('Renata Glasc')
  await button(page, 'Commit pick').click()
  await expect(page.getByText('A playable line exists if you change the Game 5 support reserve (Renata Glasc).')).toBeVisible()
  await button(page, 'Prepare').click()
  await page.getByLabel('Protect this slot').uncheck()
  await button(page, 'Rehearse').click()
  await expect(page.getByRole('button', { name: /Open Braum.*2 changes.*Alistar/ })).toBeVisible()
})

test('reveals recorded continuation without changing the branch and forks before an earlier action', async ({ page }) => {
  await page.goto('/')
  await veto(page)
  await button(page, 'Reveal historical line').click()
  await expect(page.getByRole('heading', { name: 'Historical Game 4' })).toBeVisible()
  await expect(page.getByLabel('Slot 6, FlyQuest ban, Ziggs')).toBeVisible()
  await button(page, 'Game 5').click()
  await expect(page.getByRole('heading', { name: 'Historical Game 5' })).toBeVisible()
  await button(page, 'Back to rehearsal').click()
  await expect(page.getByRole('heading', { name: 'Karma was banned' })).toBeVisible()
  await button(page, '6 Karma, FlyQuest ban').click()
  await button(page, 'Fork before slot 6').click()
  await expect(page.getByRole('heading', { name: 'FlyQuest to ban' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Search champions' })).toBeFocused()
  await button(page, 'Undo').click()
  await expect(page.getByRole('heading', { name: 'Karma was banned' })).toBeVisible()
})

test('scenario export round trips and malformed files leave the current revision intact', async ({ page }) => {
  await page.goto('/')
  await veto(page)
  await button(page, 'Pin this line').click()
  const download = page.waitForEvent('download')
  await button(page, 'Download scenario').click()
  const recorded = await download
  await button(page, 'Undo').click()
  await button(page, 'Undo').click()
  await page.getByLabel('Scenario JSON file').setInputFiles((await recorded.path())!)
  await expect(page.getByText('Scenario imported.', { exact: true })).toBeVisible()
  await expect(button(page, 'Unpin line')).toBeVisible()
  const old = JSON.parse(await readFile((await recorded.path())!, 'utf8'))
  old.handoff.build.scouting = '0'.repeat(64)
  await page.getByLabel('Scenario JSON file').setInputFiles({
    name: 'other-build.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(old)),
  })
  await expect(page.getByText(/used a different build/)).toBeVisible()
  await expect(button(page, 'Unpin line')).toBeVisible()
  await page.getByLabel('Scenario JSON file').setInputFiles({
    name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"version":99}'),
  })
  await expect(page.getByRole('alert')).toContainText('Import rejected.')
  await expect(button(page, 'Unpin line')).toBeVisible()
})

test('exports the displayed brief branch while preserving the original pin', async ({ page }) => {
  await page.goto('/')
  await veto(page)
  await button(page, 'Pin this line').click()
  await button(page, 'Game 5 reserve · Renata Glasc').click()
  await expect(button(page, 'Game 5 depends on filed reserve')).toHaveClass('reserve-game')
  await page.getByRole('button', { name: /Open Renata Glasc.*2 changes/ }).click()
  await button(page, 'Open brief').click()
  await expect(page.getByRole('heading', { name: 'Open Renata Glasc' })).toBeVisible()
  await expect(page.getByText(/Choose this before locking your picks if you expect FlyQuest to take Alistar/)).toBeVisible()
  const download = page.waitForEvent('download')
  await button(page, 'Export scenario').click()
  const exported = JSON.parse(await readFile((await (await download).path())!, 'utf8'))
  expect(exported.pinned).toBe('spend')
  expect(exported.version).toBe(2)
  expect(exported.handoff.result.line).toMatchObject({ branch: 'spend', opener: 'Renata Glasc', proven: true })
  await expect(page.locator('.brief-heading')).toContainText(`Revision ${exported.revision}`)
  await button(page, 'Rehearse').click()
  await expect(page.getByRole('button', { name: /Open Braum.*Pinned/ })).toBeVisible()
})

test('attributes the trigger to the team that actually banned the opener', async ({ page }) => {
  await page.goto('/')
  await veto(page)
  const pending = page.waitForEvent('download')
  await button(page, 'Download scenario').click()
  const exported = JSON.parse(await readFile((await (await pending).path())!, 'utf8'))
  exported.plan.team = 'away'
  await page.getByLabel('Scenario JSON file').setInputFiles({
    name: 'own-veto.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(exported)),
  })
  await expect(page.getByText('Scenario imported.', { exact: true })).toBeVisible()
  await button(page, 'Open brief').click()
  await expect(page.getByText('Trigger FlyQuest vetoes Karma.')).toBeVisible()
})

test('pins a handoff, reloads offline, and renders A4 and Letter print files', async ({ page, context }, info) => {
  await page.goto('/')
  await veto(page)
  await button(page, 'Pin this line').click()
  await expect(button(page, 'Unpin line')).toBeVisible()
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  await context.setOffline(true)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(button(page, 'Unpin line')).toBeVisible()
  await button(page, 'Open brief').click()
  await expect(page.getByRole('heading', { name: 'Open Braum' })).toBeVisible()
  await expect(page.getByText(/FlyQuest vetoes Karma/)).toBeVisible()
  await expect(page.getByText(/Game 5.*Renata Glasc/)).toBeVisible()
  await page.pdf({ path: info.outputPath('brief-a4.pdf'), format: 'A4', printBackground: true })
  await page.pdf({ path: info.outputPath('brief-letter.pdf'), format: 'Letter', printBackground: true })
})

test('prints a long Bo5 with twenty named reserves and an alternate in each paper size', async ({ page }, info) => {
  await page.goto('/')
  const roles = ['Top', 'Jungle', 'Mid', 'Bot', 'Support'] as const
  const catalog: string[] = JSON.parse(await readFile('src/data/catalog.json', 'utf8'))
  const champions = catalog.filter(name => name.length >= 8).slice(0, 30)
  const entry = (champion: string): PoolEntry => ({ champion, comfort: 2, tags: [], excluded: false })
  const reserves = Array.from({ length: 20 }, (_, index) => ({
    game: 2 + Math.floor(index / 5), role: roles[index % 5], champion: champions[index + 5], protected: true,
  }))
  const draft: Scenario = {
    version: 1, source: 'manual', patch: '26.10', pinned: null,
    names: { home: 'Training Group Championship Starter', away: 'Other Regional Championship Team' },
    series: {
      format: 5, ruleset: 'hard-fearless-2026-v1', disabled: [], allowPass: true, entitlement: 'explicit',
      games: [{ selection: { holder: 'home', dimension: 'order', blue: 'home', first: 'home' }, actions: [], winner: null }],
    },
    plan: {
      team: 'home', targetGame: 1, opener: champions[0], needs: [], reserves,
      filed: Object.fromEntries(roles.map((role, index) => [role, champions[index]])) as Plan['filed'],
      pools: Object.fromEntries(roles.map((role, index) => [role,
        Array.from({ length: 6 }, (_, candidate) => entry(champions[index + candidate * 5])),
      ])) as Plan['pools'],
      starters: Object.fromEntries(roles.map(role => [role, `Representative Competition ${role}`])),
      substitutions: reserves.map((reserve, index) => ({
        game: reserve.game, role: reserve.role, player: `Championship Reserve Competitor ${String(index + 1).padStart(2, '0')}`,
        pool: [entry(reserve.champion), entry(champions[25 + index % 5])],
      })),
    },
  }
  await page.getByLabel('Scenario JSON file').setInputFiles({
    name: 'long-brief.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(draft)),
  })
  await expect(page.getByText('Scenario imported.', { exact: true })).toBeVisible()
  await expect(page.locator('#workspace')).toHaveAttribute('data-search-state', 'settled')
  await button(page, 'Open brief').click()
  await expect(page.getByText('Alternate', { exact: true })).toBeVisible()
  for (const format of ['A4', 'Letter'] as const) {
    await page.pdf({ path: info.outputPath(`brief-stress-${format.toLowerCase()}.pdf`), format, printBackground: true })
  }
})

test('checks accessibility on all three workflow views and a narrow brief', async ({ page }) => {
  await page.goto('/')
  await veto(page)
  for (const screen of ['Rehearse', 'Prepare', 'Brief']) {
    await button(page, screen).click()
    const scan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    expect(scan.violations).toEqual([])
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByRole('heading', { name: 'Open Braum' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('keeps the active decision first on a narrow board and discards results from rapid undo', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?game=4')
  const search = page.getByRole('textbox', { name: 'Search champions' })
  const evidence = page.getByRole('complementary', { name: 'Opponent evidence' })
  await expect(search).toBeVisible()
  await expect(evidence.getByRole('button', { name: 'G3+', exact: true })).toBeHidden()
  const ordered = await page.locator('#workspace').evaluate(workspace => {
    const active = workspace.querySelector('.decision-column')!
    const board = workspace.querySelector('.draft-board')!
    return active.getBoundingClientRect().top < board.getBoundingClientRect().top &&
      Boolean(active.compareDocumentPosition(board) & Node.DOCUMENT_POSITION_FOLLOWING)
  })
  expect(ordered).toBe(true)

  for (let edit = 0; edit < 3; edit++) {
    await search.fill('Karma')
    await page.evaluate(() => new Promise<void>(resolve => {
      const workspace = document.querySelector<HTMLElement>('#workspace')!
      const revision = workspace.dataset.revision
      const undo = document.querySelector<HTMLButtonElement>('[aria-label="Undo"]')!
      const observer = new MutationObserver(() => {
        if (workspace.dataset.revision === revision || undo.disabled) return
        observer.disconnect()
        undo.click()
        resolve()
      })
      observer.observe(workspace, { attributes: true, attributeFilter: ['data-revision'] })
      workspace.querySelector<HTMLButtonElement>('.picker-section button[type="submit"]')!.click()
    }))
    await expect(page.getByRole('heading', { name: 'FlyQuest to ban' })).toBeVisible()
    await expect(page.locator('#workspace')).toHaveAttribute('data-search-state', 'settled')
    await expect(page.getByRole('heading', { name: 'Karma was banned' })).toHaveCount(0)
  }
})

test('prepares a blank series and saves independent map and selection choices', async ({ page }) => {
  await page.goto('/')
  await button(page, 'Prepare').click()
  await button(page, 'Blank Bo3').click()
  await page.getByLabel('Home team').fill('Review Team')
  await page.getByLabel('Away team').fill('Practice Team')
  await page.getByLabel('Patch', { exact: true }).fill('26.10')
  await button(page, 'Save series details').click()
  await page.getByText('Compare first pick and blue side', { exact: true }).click()
  await button(page, 'Preview take first pick when opponent takes blue').click()
  await expect(page.getByLabel('Practice Team map choice')).toHaveValue('blue')
  await button(page, 'Apply First Selection').click()
  await page.getByLabel('Add champion').selectOption('Alistar')
  await button(page, 'Add to Support').click()
  await page.getByLabel('Alistar comfort').selectOption('2')
  await button(page, 'Rehearse').click()
  await expect(page.getByText('Review Team · Red · First pick')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Review Team to ban' })).toBeVisible()
  await button(page, 'Pass').click()
  await expect(page.getByRole('heading', { name: 'Practice Team to ban' })).toBeVisible()
})

test('compares both opponent replies and applies a named substitute only in the filed game', async ({ page }) => {
  await page.goto('/?game=4')
  await button(page, 'Prepare').click()
  await page.getByText('Compare first pick and blue side', { exact: true }).click()
  const comparison = page.locator('.selection-options').first()
  await expect(comparison.getByText('Take first pick')).toBeVisible()
  await expect(comparison.getByText('Take blue side')).toBeVisible()
  await expect(comparison.getByText('Opponent drafts first', { exact: true })).toBeVisible()
  await expect(comparison.getByText('Opponent takes blue', { exact: true })).toBeVisible()
  await page.getByText('File a substitute for Support').click()
  await page.getByLabel('Substitute game').selectOption('4')
  await page.getByLabel('New substitute name').fill('Review Sub')
  await button(page, 'File substitute').click()
  await page.getByLabel('Add champion').selectOption('Braum')
  await button(page, 'Add to Support').click()
  await button(page, 'Rehearse').click()
  await expect(page.getByRole('button', { name: /Open Braum.*1 change.*Renata Glasc/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Open Renata Glasc.*2 changes/ })).toHaveCount(0)
  await button(page, 'Open brief').click()
  await expect(page.getByRole('row', { name: /Support.*Review Sub.*Braum/ })).toBeVisible()
})

test('carries a later reserve into its game’s filed assignment', async ({ page }) => {
  await page.goto('/?game=4')
  await button(page, 'Prepare').click()
  await page.getByLabel('Plan game').selectOption('5')
  await expect(page.getByLabel('Filed Support', { exact: true })).toHaveValue('Renata Glasc')
  await expect(page.getByLabel('Intended opener')).toHaveValue('Renata Glasc')
  await expect(page.getByText('Game 5 filed with its reserved support assignment.')).toBeVisible()
  await page.getByLabel('Plan game').selectOption('4')
  await expect(page.getByLabel('Filed Support', { exact: true })).toHaveValue('Karma')
  await expect(page.getByLabel('Intended opener')).toHaveValue('Karma')
  await expect(page.getByRole('button', { name: 'Remove Renata Glasc reserve' })).toBeVisible()
  await button(page, 'Undo').click()
  await expect(page.getByLabel('Filed Support', { exact: true })).toHaveValue('Renata Glasc')
  await button(page, 'Redo').click()
  await expect(page.getByLabel('Filed Support', { exact: true })).toHaveValue('Karma')
})

test('preserves the first saved edit when two tabs edit the same revision', async ({ page, context }) => {
  await page.goto('/?game=4')
  const other = await context.newPage()
  await other.goto('/?game=4')
  await expect(button(other, 'Commit ban')).toBeVisible()
  await veto(page)
  await expect(other.getByText('Another tab saved a newer draft.')).toBeVisible()
  await other.getByRole('textbox', { name: 'Search champions' }).fill('Ziggs')
  await button(other, 'Commit ban').click()
  await expect(other.getByText(/Another tab saved first/)).toBeVisible()
  await expect(button(other, '6 Ziggs, FlyQuest ban')).toBeVisible()
  const copy = other.waitForEvent('download')
  await button(other, 'Download this draft').click()
  const exported = JSON.parse(await readFile((await (await copy).path())!, 'utf8'))
  expect(exported.series.games[3].actions[5].champion).toBe('Ziggs')
  await button(other, 'Load saved draft').click()
  await expect(button(other, '6 Karma, FlyQuest ban')).toBeVisible()
})

test('checks patch eligibility for draft actions and imported files', async ({ page }) => {
  await page.goto('/')
  await button(page, 'Prepare').click()
  await button(page, 'Blank Bo3').click()
  await page.getByLabel('Patch', { exact: true }).fill('25.13')
  await button(page, 'Save series details').click()
  await button(page, 'Rehearse').click()
  const search = page.getByRole('textbox', { name: 'Search champions' })
  await search.fill('Yunara')
  await expect(button(page, 'Commit ban')).toBeDisabled()
  await expect(page.getByText('No champion matches this search.')).toBeVisible()
  await button(page, 'Prepare').click()
  await page.getByLabel('Patch', { exact: true }).fill('25.14')
  await button(page, 'Save series details').click()
  await button(page, 'Rehearse').click()
  await search.fill('Yunara')
  await button(page, 'Commit ban').click()
  const pending = page.waitForEvent('download')
  await button(page, 'Download scenario').click()
  const exported = JSON.parse(await readFile((await (await pending).path())!, 'utf8'))
  exported.patch = '25.13'
  await page.getByLabel('Scenario JSON file').setInputFiles({
    name: 'older-patch.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(exported)),
  })
  await expect(page.getByRole('alert')).toContainText('Yunara is unavailable on patch 25.13')
})

test('scouting exposes paired series and earlier opponent pools', async ({ page }) => {
  await page.goto('/?game=4')
  await page.getByText('Cohort and source', { exact: true }).click()
  await page.getByLabel('Series reached').selectOption('5')
  await page.getByLabel("Opponent's prior use of the champion").selectOption('unseen')
  await expect(page.getByRole('region', { name: 'Matched first-ban comparison' })).toContainText('series that reached G5')
  await expect(page.getByLabel('First pick champion')).toBeVisible()
})
