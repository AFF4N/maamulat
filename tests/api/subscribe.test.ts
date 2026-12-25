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

const validKeys = { auth: 'authSecret_123', p256dh: 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFg' }
const old = JSON.stringify({ endpoint: 'https://push.example/one', keys: validKeys })
const other = JSON.stringify({ endpoint: 'https://push.example/two', keys: validKeys })
const fetchMock = vi.fn()

beforeEach(() => {
  vi.stubEnv('KV_REST_API_URL', 'https://redis.example')
  vi.stubEnv('KV_REST_API_TOKEN', 'token')
  fetchMock.mockReset()
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ result: 1 }) })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

describe('subscription endpoint', () => {
  it('rejects unsupported methods, SSRF/non-HTTPS endpoints, missing or oversized keys, and bad expirationTime', async () => {
    expect((await call('GET')).code).toBe(405)
    expect((await call('POST', { action: 'subscribe' })).code).toBe(400)
    expect((await call('POST', { action: 'subscribe', subscription: { endpoint: 'http://insecure.example/one', keys: validKeys } })).code).toBe(400)
    // SSRF host rejections
    for (const endpoint of [
      'https://localhost/hook',
      'https://127.0.0.1/hook',
      'https://169.254.169.254/latest/meta-data',
      'https://[::1]/hook',
      'https://internal.local/hook',
      'https://push.example:8443/hook',
    ]) {
      expect((await call('POST', { action: 'subscribe', subscription: { endpoint, keys: validKeys } })).code).toBe(400)
    }
    // Missing, invalid, or oversized keys / bad expirationTime
    expect((await call('POST', { action: 'subscribe', subscription: { endpoint: 'https://push.example/one' } })).code).toBe(400)
    expect((await call('POST', { action: 'subscribe', subscription: { endpoint: 'https://push.example/one', keys: { auth: 'a', p256dh: 'x'.repeat(300) } } })).code).toBe(400)
    expect((await call('POST', { action: 'subscribe', subscription: { endpoint: 'https://push.example/one', keys: validKeys, expirationTime: { big: true } } })).code).toBe(400)
    vi.stubEnv('KV_REST_API_TOKEN', '')
    expect((await call('POST', { action: 'subscribe' })).code).toBe(400)
  })

  it('acknowledges valid payloads when Redis is not configured', async () => {
    vi.stubEnv('KV_REST_API_TOKEN', '')
    const res = await call('POST', {
      action: 'subscribe',
      subscription: { endpoint: 'https://push.example/one', keys: validKeys },
    })
    expect(res.code).toBe(200)
    expect(res.headers['Cache-Control']).toBe('no-store')
    expect(res.data).toMatchObject({ success: true })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('atomically stores sanitized subscription in endpoint-keyed Hash in one Redis call', async () => {
    const subscription = {
      endpoint: 'https://push.example/one',
      expirationTime: null,
      keys: { ...validKeys, extra: 'ignore' },
      untrustedBlob: 'should-not-be-stored',
    }
    const res = await call('POST', { action: 'subscribe', subscription, timezone: 'Asia/Kuala_Lumpur' })
    expect(res.code).toBe(200)
    expect(res.data).toMatchObject({ success: true, timezone: 'Asia/Kuala_Lumpur' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const hsetCmd = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(hsetCmd[0]).toBe('HSET')
    expect(hsetCmd[1]).toBe('maamulat_push_subscriptions_v2')
    expect(hsetCmd[2]).toBe(subscription.endpoint)
    expect(JSON.parse(hsetCmd[3])).toEqual({
      endpoint: subscription.endpoint,
      timezone: 'Asia/Kuala_Lumpur',
      expirationTime: null,
      keys: validKeys,
    })
  })

  it('deletes matching subscription from Hash and cleans up legacy Set entries on unsubscribe', async () => {
    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => ({ result: 1 }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ result: [old, other, '{'] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ result: 1 }) })
    const res = await call('POST', { action: 'unsubscribe', endpoint: 'https://push.example/one' })
    expect(res.code).toBe(200)
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual([
      'HDEL', 'maamulat_push_subscriptions_v2', 'https://push.example/one',
    ])
    expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual([
      'SREM', 'maamulat_push_subscriptions', old,
    ])
  })

  it('returns sanitized 500 errors on Redis failures without leaking internals', async () => {
    fetchMock.mockRejectedValueOnce(new Error('secret internal redis host'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await call('POST', { action: 'unsubscribe', endpoint: 'x' })
    expect(res.code).toBe(500)
    expect(res.data).toEqual({ success: false, error: 'Failed to update subscription.' })
  })
})
