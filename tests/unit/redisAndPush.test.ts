import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as redis from '../../src/utils/redisUtils'
import { dispatchWebPush, initVapid } from '../../src/utils/pushUtils'
import { DAILY_REMINDERS } from '../../src/constants/dailyReminders'
import webpush from 'web-push'

vi.mock('web-push', () => ({ default: { setVapidDetails: vi.fn(), sendNotification: vi.fn() } }))

let store: Map<string, string>
let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  vi.stubEnv('KV_REST_API_URL', 'https://redis.example')
  vi.stubEnv('KV_REST_API_TOKEN', 'token')
  store = new Map()
  fetchMock = vi.fn(async (_url, options) => {
    const [op, key, value] = JSON.parse(options.body)
    let result: unknown = null
    if (op === 'GET') result = store.get(key) ?? null
    if (op === 'SET') { store.set(key, value); result = 'OK' }
    if (op === 'HVALS') result = []
    if (op === 'HSET') result = 1
    if (op === 'HDEL') result = 1
    if (op === 'SMEMBERS') result = []
    if (op === 'SREM') result = 1
    return { ok: true, json: async () => ({ result }) }
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

describe('Redis persistence', () => {
  it('reads configuration and sends authenticated commands', async () => {
    expect(redis.getRedisEnv()).toMatchObject({ isConfigured: true, token: 'token' })
    await expect(redis.runRedis(['SET', 'key', 'value'])).resolves.toBe('OK')
    expect(fetchMock).toHaveBeenCalledWith('https://redis.example', expect.objectContaining({
      method: 'POST', headers: expect.objectContaining({ Authorization: 'Bearer token' }),
    }))
    await expect(redis.runRedis(['GET', 'key'])).resolves.toBe('value')
  })
  it('handles missing, placeholder, and invalid configuration plus read/write failures', async () => {
    vi.stubEnv('KV_REST_API_TOKEN', '')
    await expect(redis.getSubscriptions()).rejects.toThrow(/not configured/i)
    expect(fetchMock).not.toHaveBeenCalled()

    // Rejects Vercel [SENSITIVE] placeholders and non-URL strings
    vi.stubEnv('KV_REST_API_URL', '[SENSITIVE]')
    vi.stubEnv('KV_REST_API_TOKEN', '[SENSITIVE]')
    expect(redis.getRedisEnv().isConfigured).toBe(false)
    await expect(redis.saveStoredReminders([{ id: 'a', title: 'A', body: 'B', url: '/' }])).rejects.toThrow(/not configured/i)

    vi.stubEnv('KV_REST_API_URL', 'https://redis.example')
    vi.stubEnv('KV_REST_API_TOKEN', 'token')
    fetchMock.mockRejectedValueOnce(new Error('offline'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(redis.runRedis(['GET', 'x'])).resolves.toBeNull()

    // Strict write fails loudly on HTTP 401 or Redis error payload
    fetchMock.mockResolvedValueOnce({ ok: false, status: 401, json: async () => ({ error: 'WRONGPASS' }) })
    await expect(redis.saveStoredReminders([{ id: 'a', title: 'A', body: 'B', url: '/' }])).rejects.toThrow('WRONGPASS')

    // Transient GET failure aborts mutation instead of overwriting custom reminders with defaults
    store.set('maamulat_custom_reminders', JSON.stringify([{ id: 'custom', title: 'Custom', body: 'Keep me', url: '/' }]))
    fetchMock.mockRejectedValueOnce(new Error('temporary outage'))
    await expect(redis.addStoredReminder({ title: 'New', body: 'Body' })).rejects.toThrow('temporary outage')
    expect(JSON.parse(store.get('maamulat_custom_reminders')!)).toHaveLength(1)
    expect(JSON.parse(store.get('maamulat_custom_reminders')!)[0].id).toBe('custom')
  })
  it('seeds defaults and normalizes missing fields', async () => {
    const reminders = await redis.getStoredReminders()
    expect(reminders).toHaveLength(DAILY_REMINDERS.length)
    expect(store.has('maamulat_custom_reminders')).toBe(true)
    store.set('maamulat_custom_reminders', JSON.stringify([{ title: 'A', body: 'B' }]))
    expect(await redis.getStoredReminders()).toEqual([
      {
        id: 'rem_1',
        title: 'A',
        body: 'B',
        url: '/?action=missing-reports',
        isDefault: true,
        scheduleEnabled: true,
        scheduleTimePkt: '21:00',
        scheduleDays: [0, 1, 2, 3, 4, 5, 6],
      },
    ])
    expect(redis.normalizeScheduleTimePkt('6:05')).toBe('06:05')
    expect(redis.normalizeScheduleTimePkt('99:00')).toBe('21:00')
    expect(redis.normalizeScheduleDays([5, 1, 5, 9, -1])).toEqual([1, 5])
  })
  it('merges Hash and legacy Set subscriptions with Hash taking precedence', async () => {
    const legacy = JSON.stringify({ endpoint: 'https://push.example/a', timezone: 'Asia/Karachi' })
    const fresh = JSON.stringify({ endpoint: 'https://push.example/a', timezone: 'Asia/Kuala_Lumpur' })
    const legacyOnly = JSON.stringify({ endpoint: 'https://push.example/b', timezone: 'UTC' })
    fetchMock.mockImplementationOnce(async () => ({ ok: true, json: async () => ({ result: [fresh] }) }))
      .mockImplementationOnce(async () => ({ ok: true, json: async () => ({ result: [legacy, legacyOnly] }) }))

    const subs = await redis.getSubscriptions()
    expect(subs).toEqual([fresh, legacyOnly])
  })
  it('adds, edits and deletes reminders', async () => {
    await redis.saveStoredReminders([{ id: 'a', title: 'A', body: 'B', url: '/' }])
    vi.spyOn(Date, 'now').mockReturnValue(123)
    expect(await redis.addStoredReminder({ title: ' C ', body: ' D ' })).toHaveLength(2)
    const updated = await redis.updateStoredReminder({ id: 'rem_123', title: ' Edited ' })
    expect(updated[1].title).toBe('Edited')
    const remaining = await redis.deleteStoredReminder('a')
    expect(remaining).toHaveLength(1)
    await expect(redis.updateStoredReminder({ id: 'missing', title: 'X' })).rejects.toMatchObject({ status: 404 })
    await expect(redis.deleteStoredReminder(0)).rejects.toMatchObject({ status: 400 })
    await redis.saveStoredReminders([
      { id: 'a', title: 'A', body: 'B', url: '/' },
      { id: 'b', title: 'C', body: 'D', url: '/' },
    ])
    await expect(redis.deleteStoredReminder('missing')).rejects.toMatchObject({ status: 404 })
  })
  it('recovers from malformed stored reminders', async () => {
    store.set('maamulat_custom_reminders', '{')
    expect(await redis.getStoredReminders()).toHaveLength(DAILY_REMINDERS.length)
  })
})

describe('web push dispatch', () => {
  it('checks VAPID configuration and reports invalid keys', () => {
    vi.stubEnv('VAPID_PUBLIC_KEY', '')
    vi.stubEnv('VITE_VAPID_PUBLIC_KEY', '')
    vi.stubEnv('VAPID_PRIVATE_KEY', '')
    expect(initVapid().configured).toBe(false)
    vi.stubEnv('VAPID_PUBLIC_KEY', 'public')
    vi.stubEnv('VAPID_PRIVATE_KEY', 'private')
    expect(initVapid().configured).toBe(true)
    vi.mocked(webpush.setVapidDetails).mockImplementationOnce(() => { throw new Error('bad key') })
    expect(initVapid().error).toContain('bad key')
  })
  it('counts successes, expired subscriptions and failures', async () => {
    vi.mocked(webpush.sendNotification)
      .mockResolvedValueOnce({} as never)
      .mockRejectedValueOnce({ statusCode: 410 })
      .mockRejectedValueOnce({ statusCode: 500 })
    const result = await dispatchWebPush(['{"endpoint":"a"}', '{"endpoint":"b"}', '{"endpoint":"c"}', '{'],
      { title: 'Title', body: 'Body' })
    expect(result).toEqual({ sentCount: 1, prunedCount: 1, failedCount: 2 })
    expect(fetchMock).toHaveBeenCalledWith('https://redis.example', expect.objectContaining({
      body: JSON.stringify(['HDEL', 'maamulat_push_subscriptions_v2', 'b']),
    }))
    expect(fetchMock).toHaveBeenCalledWith('https://redis.example', expect.objectContaining({
      body: JSON.stringify(['SREM', 'maamulat_push_subscriptions', '{"endpoint":"b"}']),
    }))
    expect(JSON.parse(vi.mocked(webpush.sendNotification).mock.calls[0][1] as string)).toMatchObject({
      title: 'Title', url: '/?action=missing-reports', icon: '/icon.svg',
    })
  })
})
