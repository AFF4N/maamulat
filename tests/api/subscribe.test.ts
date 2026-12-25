import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import subscribe from '../../api/subscribe'

async function call(method: string, body?: object) {
  const res = {
    code: 0,
    data: undefined as unknown,
    headers: {} as Record<string, string>,
    setHeader(key: string, value: string) { this.headers[key] = value; return this },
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
  fetchMock.mockReset()
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ result: [old, other, '{'] }) })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

describe('subscription endpoint', () => {
  it('rejects unsupported methods, non-HTTPS endpoints, and invalid payloads', async () => {
    expect((await call('GET')).code).toBe(405)
    expect((await call('POST', { action: 'subscribe' })).code).toBe(400)
    expect((await call('POST', { action: 'subscribe', subscription: { endpoint: 'http://insecure.example/one' } })).code).toBe(400)
    vi.stubEnv('KV_REST_API_TOKEN', '')
    expect((await call('POST', { action: 'subscribe' })).code).toBe(400)
  })

  it('acknowledges valid payloads when Redis is not configured', async () => {
    vi.stubEnv('KV_REST_API_TOKEN', '')
    const res = await call('POST', {
      action: 'subscribe',
      subscription: { endpoint: 'https://push.example/one' },
    })
    expect(res.code).toBe(200)
    expect(res.headers['Cache-Control']).toBe('no-store')
    expect(res.data).toMatchObject({ success: true })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('adds the sanitized subscription first, strips unknown fields, and prunes stale entries', async () => {
    const subscription = {
      endpoint: 'https://push.example/one',
      keys: { auth: 'new', p256dh: 'pub', extra: 'ignore' },
      untrustedBlob: 'should-not-be-stored',
    }
    const res = await call('POST', { action: 'subscribe', subscription, timezone: 'Asia/Kuala_Lumpur' })
    expect(res.code).toBe(200)
    expect(res.data).toMatchObject({ success: true, timezone: 'Asia/Kuala_Lumpur' })
    expect(fetchMock).toHaveBeenCalledTimes(3)
    const saddCmd = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(saddCmd[0]).toBe('SADD')
    const saved = JSON.parse(saddCmd[2])
    expect(saved).toEqual({
      endpoint: subscription.endpoint,
      timezone: 'Asia/Kuala_Lumpur',
      keys: { auth: 'new', p256dh: 'pub' },
    })
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual(['SMEMBERS', 'maamulat_push_subscriptions'])
    expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual(['SREM', 'maamulat_push_subscriptions', old])
  })

  it('removes matching subscriptions on unsubscribe', async () => {
    const res = await call('POST', { action: 'unsubscribe', endpoint: 'https://push.example/one' })
    expect(res.code).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual(['SREM', 'maamulat_push_subscriptions', old])
  })

  it('returns sanitized 500 errors on Redis failures without leaking internals', async () => {
    fetchMock.mockRejectedValueOnce(new Error('secret internal redis host'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await call('POST', { action: 'unsubscribe', endpoint: 'x' })
    expect(res.code).toBe(500)
    expect(res.data).toEqual({ success: false, error: 'Failed to update subscription.' })
  })
})
