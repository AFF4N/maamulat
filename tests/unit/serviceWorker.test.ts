import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'

const source = readFileSync('public/sw.js', 'utf8')
function worker() {
  const listeners = new Map<string, (event: any) => void>()
  const cache = { addAll: vi.fn().mockResolvedValue(undefined), put: vi.fn().mockResolvedValue(undefined) }
  const caches = { open: vi.fn().mockResolvedValue(cache), keys: vi.fn().mockResolvedValue(['old', 'maamulat-cache-v1', 'maamulat-cache-v2']),
    delete: vi.fn().mockResolvedValue(true), match: vi.fn().mockResolvedValue(undefined) }
  const self = { origin: 'https://app.example', addEventListener: (name: string, fn: (e: any) => void) => listeners.set(name, fn),
    skipWaiting: vi.fn().mockResolvedValue(undefined), clients: { claim: vi.fn().mockResolvedValue(undefined) },
    registration: { showNotification: vi.fn().mockResolvedValue(undefined) } }
  const clients = { matchAll: vi.fn().mockResolvedValue([]), openWindow: vi.fn().mockResolvedValue(undefined) }
  const fetch = vi.fn()
  runInNewContext(source, { self, caches, clients, fetch, Date, Promise, Response })
  function emit(name: string, data: object = {}) {
    let promise: Promise<unknown> | undefined
    listeners.get(name)!({ ...data, waitUntil: (p: Promise<unknown>) => { promise = p },
      respondWith: (p: Promise<unknown>) => { promise = p } })
    return promise
  }
  return { emit, self, caches, cache, clients, fetch }
}

describe('service worker', () => {
  it('precaches the shell and removes obsolete caches on activation', async () => {
    const w = worker()
    await w.emit('install')
    expect(w.cache.addAll).toHaveBeenCalledWith(['/', '/index.html', '/manifest.json', '/icon.svg'])
    expect(w.self.skipWaiting).toHaveBeenCalledOnce()
    await w.emit('activate')
    expect(w.caches.delete).toHaveBeenCalledWith('old')
    expect(w.caches.delete).toHaveBeenCalledWith('maamulat-cache-v1')
    expect(w.caches.delete).not.toHaveBeenCalledWith('maamulat-cache-v2')
    expect(w.self.clients.claim).toHaveBeenCalledOnce()
  })
  it('uses the cached shell when navigation fails offline', async () => {
    const w = worker()
    w.fetch.mockRejectedValue(new Error('offline'))
    w.caches.match.mockResolvedValueOnce(undefined).mockResolvedValueOnce('shell')
    expect(await w.emit('fetch', { request: { method: 'GET', url: 'https://app.example/', mode: 'navigate' } })).toBe('shell')
    expect(w.caches.match).toHaveBeenCalledWith('/index.html')
  })
  it('serves cached assets, returns 503 for uncached offline assets, and ignores non-GET and /api requests', async () => {
    const w = worker()
    w.caches.match.mockResolvedValueOnce('cached').mockResolvedValueOnce(undefined)
    w.fetch.mockRejectedValue(new Error('offline'))
    expect(await w.emit('fetch', { request: { method: 'GET', url: 'https://app.example/a.js', mode: 'cors' } })).toBe('cached')
    const offlineRes = (await w.emit('fetch', { request: { method: 'GET', url: 'https://app.example/missing.js', mode: 'cors' } })) as Response
    expect(offlineRes).toBeInstanceOf(Response)
    expect(offlineRes.status).toBe(503)
    expect(w.emit('fetch', { request: { method: 'POST', url: 'https://app.example/api' } })).toBeUndefined()
    expect(w.emit('fetch', { request: { method: 'GET', url: 'https://app.example/api/admin?pin=1234', mode: 'cors' } })).toBeUndefined()
  })
  it('displays push payloads and handles text payloads', async () => {
    const w = worker()
    await w.emit('push', { data: { json: () => ({ title: 'Reminder', body: 'Check in', url: '/today' }) } })
    expect(w.self.registration.showNotification).toHaveBeenCalledWith('Reminder', expect.objectContaining({
      body: 'Check in', data: expect.objectContaining({ url: '/today' }),
    }))
    await w.emit('push', { data: { json: () => { throw Error() }, text: () => 'plain' } })
    expect(w.self.registration.showNotification).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ body: 'plain' }))
  })
  it('focuses an existing window or opens a new one, and dismisses close actions', async () => {
    const w = worker()
    const close = vi.fn(), focus = vi.fn(), navigate = vi.fn()
    const notification = { close, data: { url: '/report' } }
    w.clients.matchAll.mockResolvedValueOnce([{ url: 'https://app.example/', focus, navigate }])
    await w.emit('notificationclick', { notification, action: 'open' })
    expect(navigate).toHaveBeenCalledWith('/report')
    expect(focus).toHaveBeenCalledOnce()
    await w.emit('notificationclick', { notification, action: 'open' })
    expect(w.clients.openWindow).toHaveBeenCalledWith('/report')
    expect(w.emit('notificationclick', { notification, action: 'close' })).toBeUndefined()
    expect(close).toHaveBeenCalledTimes(3)
  })
})
