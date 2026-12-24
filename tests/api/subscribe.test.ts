import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import subscribe from '../../api/subscribe'

async function call(method: string, body?: object) {
  const res = { code: 0, data: undefined as unknown,
    status(code: number) { this.code = code; return this },
    json(data: unknown) { this.data = data; return this },
  }
  await subscribe({ method, body } as any, res as any)
  return res
}
const old = JSON.stringify({ endpoint: 'https://push.example/one', keys: {} })
const other = JSON.stringify({ endpoint: 'https://push.example/two' })
const fetchMock = vi.fn()
beforeEach(() => {
  vi.stubEnv('KV_REST_API_URL', 'https://redis.example')
  vi.stubEnv('KV_REST_API_TOKEN', 'token')
  fetchMock.mockResolvedValue({ json: async () => ({ result: [old, other, '{'] }) })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

describe('subscription endpoint', () => {
  it('rejects methods and invalid payloads', async () => {
    expect((await call('GET')).code).toBe(405)
    expect((await call('POST', { action: 'subscribe' })).code).toBe(400)
  })
  it('acknowledges when Redis is not configured', async () => {
    vi.stubEnv('KV_REST_API_TOKEN', '')
    expect((await call('POST', { action: 'subscribe' })).data).toMatchObject({ success: true })
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it('replaces only the matching endpoint on subscription and stores validated timezone', async () => {
    const subscription = { endpoint: 'https://push.example/one', keys: { auth: 'new' } }
    const res = await call('POST', { action: 'subscribe', subscription, timezone: 'Asia/Kuala_Lumpur' })
    expect(res.code).toBe(200)
    expect(res.data).toMatchObject({ success: true, timezone: 'Asia/Kuala_Lumpur' })
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/srem/'), expect.any(Object))
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining(encodeURIComponent('"timezone":"Asia/Kuala_Lumpur"')),
      expect.any(Object)
    )
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })
  it('removes matching subscriptions on unsubscribe', async () => {
    expect((await call('POST', { action: 'unsubscribe', endpoint: 'https://push.example/one' })).code).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
  it('reports fetch errors', async () => {
    fetchMock.mockRejectedValueOnce(new Error('offline'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await call('POST', { action: 'unsubscribe', endpoint: 'x' })).data).toEqual({ error: 'offline' })
  })
})
