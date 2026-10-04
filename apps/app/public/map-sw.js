/*
 * THE FIELD MAP'S SERVICE WORKER (0067) — registered by /admin/map with scope
 * /admin/map, so it controls the map's own pages and nothing else in the app.
 *
 * What it keeps, so the map still opens and draws with no signal:
 *   - the street tiles, fonts and sprites, and the satellite imagery, as they
 *     are viewed (and every tile of an area saved from the map's menu);
 *   - the app's own hashed scripts and styles, and the map's worker;
 *   - the map page itself and the last answers for the view, a pin's details
 *     and the place list — used only when the network does not answer.
 *
 * Writes are never touched here: captures and edits wait in the page's own
 * IndexedDB outbox (outbox.ts) and are sent by the page.
 */

const VERSION = "map-v1"
const SHELL = `${VERSION}-shell`
const TILES = `${VERSION}-tiles`
const IMAGERY = `${VERSION}-imagery`
const DATA = `${VERSION}-data`
const LIMITS = { [SHELL]: 400, [TILES]: 12000, [IMAGERY]: 6000, [DATA]: 400 }

self.addEventListener("install", () => {
  self.skipWaiting()
})

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(keys.filter((k) => k.startsWith("map-") && !k.startsWith(VERSION)).map((k) => caches.delete(k)))
      await self.clients.claim()
    })()
  )
})

const puts = {}

const trim = async (name) => {
  puts[name] = (puts[name] || 0) + 1
  if (puts[name] % 50 !== 0) return
  const cache = await caches.open(name)
  const keys = await cache.keys()
  const over = keys.length - LIMITS[name]
  for (let i = 0; i < over; i += 1) await cache.delete(keys[i])
}

const store = async (name, request, response) => {
  if (!response || !(response.ok || response.type === "opaque")) return
  const cache = await caches.open(name)
  await cache.put(request, response)
  await trim(name)
}

const cacheFirst = async (request, name) => {
  const cache = await caches.open(name)
  const hit = await cache.match(request)
  if (hit) return hit
  const response = await fetch(request)
  if (response.ok) store(name, request, response.clone())
  return response
}

// The network when it answers in time; the kept copy when it does not; and
// when there is no kept copy, the network however long it takes — a slow
// first visit must never be turned into an error page.
const networkFirst = async (request, name, timeoutMs) => {
  const cache = await caches.open(name)
  const network = fetch(request).then((response) => {
    if (response.ok) store(name, request, response.clone())
    return response
  })
  const first = await Promise.race([
    network.catch(() => null),
    new Promise((resolve) => setTimeout(() => resolve(null), timeoutMs)),
  ])
  if (first) return first
  const hit = await cache.match(request, { ignoreVary: true })
  return hit || network
}

self.addEventListener("fetch", (event) => {
  const request = event.request
  if (request.method !== "GET") return
  const url = new URL(request.url)
  const own = url.origin === self.location.origin

  if (url.hostname === "tiles.openfreemap.org") {
    // the style and the tile index move when OpenFreeMap publishes a new
    // planet, so they are read fresh whenever there is signal; the tiles,
    // fonts and sprites they point at are versioned and kept
    const index = url.pathname.startsWith("/styles/") || url.pathname === "/planet"
    event.respondWith(index ? networkFirst(request, TILES, 5000) : cacheFirst(request, TILES))
    return
  }
  if (url.hostname === "server.arcgisonline.com") {
    event.respondWith(cacheFirst(request, IMAGERY))
    return
  }
  if (own && (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/vendor/"))) {
    event.respondWith(cacheFirst(request, SHELL))
    return
  }
  if (own && /^\/admin\/map\/api\/(viewport|detail|places|search|review|route|tracks|drives)$/.test(url.pathname)) {
    event.respondWith(networkFirst(request, DATA, 8000))
    return
  }
  if (own && request.mode === "navigate" && url.pathname.startsWith("/admin/map")) {
    event.respondWith(networkFirst(request, SHELL, 6000))
  }
})
