import { expect, test } from '@playwright/test'
import { readdir, readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Page } from '@playwright/test'

test('keeps old assets available until open clients release the update', async ({ context }) => {
  const assets = (await readdir('dist/assets')).filter(name => /\.(js|css)$/.test(name))
  const names = ['index.html', 'sw.js', 'favicon.svg', ...assets.map(name => 'assets/' + name)]
  const first = new Map(await Promise.all(names.map(async name => [name, await readFile('dist/' + name, 'utf8')] as const)))
  const next = new Map([...first].map(([name, body]) => {
    for (const asset of assets) {
      const updated = asset.replace(/\.(js|css)$/, '-next.$1')
      name = name.replaceAll(asset, updated)
      body = body.replaceAll(asset, updated)
    }
    if (name === 'sw.js') body = body.replace(/const cacheName = "[^"]+"/, 'const cacheName = "flight-plan-test-next"')
    return [name, body] as const
  }))
  const mime = { js: 'text/javascript', css: 'text/css', html: 'text/html', svg: 'image/svg+xml' }
  const misses: string[] = []
  let release = first
  const server = createServer((request, response) => {
    const name = new URL(request.url!, 'http://127.0.0.1').pathname.slice(1) || 'index.html'
    const body = release.get(name)
    const extension = name.split('.').at(-1) as keyof typeof mime
    response.writeHead(body === undefined ? 404 : 200, {
      'Content-Type': mime[extension] ?? 'text/plain', 'Cache-Control': 'no-store',
    })
    if (body === undefined) misses.push(name)
    response.end(body)
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/?game=4`
  let reopened: Page | undefined
  try {
    const old = await context.newPage()
    await old.goto(url)
    await expect(old.getByRole('button', { name: /Open Karma/ }).first()).toBeVisible()
    await old.waitForFunction(() => !!navigator.serviceWorker.controller)
    release = next
    await old.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.update())
    await old.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting)
    await old.reload()
    await old.getByRole('textbox', { name: 'Search champions' }).fill('Karma')
    await old.getByRole('button', { name: 'Commit ban', exact: true }).click()
    await expect(old.getByRole('button', { name: /Open Braum/ })).toBeVisible()
    await context.setOffline(true)
    await old.reload()
    await expect(old.getByRole('button', { name: /Open Braum/ })).toBeVisible()
    await context.setOffline(false)
    await old.close()
    await expect.poll(async () => {
      const page = await context.newPage()
      await page.goto(url)
      const active = await page.evaluate(async () =>
        (await caches.keys()).filter(key => key.startsWith('flight-plan-')).join(','))
      if (active === 'flight-plan-test-next') reopened = page
      else await page.close()
      return active
    }).toBe('flight-plan-test-next')
    await expect(reopened!.getByRole('button', { name: /Open Braum/ })).toBeVisible()
    expect(misses.filter(name => name.startsWith('assets/'))).toEqual([])
  } finally {
    await context.setOffline(false)
    await server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
})
