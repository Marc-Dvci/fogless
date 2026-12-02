import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'

const assets = (await readdir('dist/assets')).sort().map(name => `./assets/${name}`)
const files = ['./index.html', './favicon.svg', ...assets]
const hash = createHash('sha256')
for (const file of files) hash.update(await readFile(`dist/${file}`))
const cache = `flight-plan-${hash.digest('hex').slice(0, 12)}`
const source = `
const cacheName = ${JSON.stringify(cache)}
const files = ${JSON.stringify(files)}
const immutable = new Set(files.map(path => new URL(path, self.location).href))
const scopeRoot = new URL('./', self.location).pathname
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(files.map(path =>
    new Request(new URL(path, self.location), { cache: 'reload' })))))
})
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith('flight-plan-') && key !== cacheName)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()))
})
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return
  const path = new URL(event.request.url).pathname
  if (event.request.mode === 'navigate' && (path === scopeRoot || path === scopeRoot + 'index.html')) {
    // The active worker serves one release until its last client closes.
    event.respondWith(caches.open(cacheName).then(cache => cache.match('./index.html'))
      .then(response => response || fetch(event.request)))
  } else if (immutable.has(event.request.url)) {
    event.respondWith(caches.open(cacheName).then(cache => cache.match(event.request, { ignoreVary: true }))
      .then(response => response || fetch(event.request)))
  }
})
`
await writeFile('dist/sw.js', source.trimStart())
