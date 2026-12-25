import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import admin from '../../api/admin'
import cron, {
  getDueReminderDateOffset,
  getPktClock,
  getPktDateKey,
  groupSubscriptionsByTimezone,
  isReminderDue
} from '../../api/cron-remind'
import * as redis from '../../src/utils/redisUtils'
import * as push from '../../src/utils/pushUtils'
import { getLocalClock, isValidTimeZone, normalizeTimeZone } from '../../src/utils/timezoneUtils'

vi.mock('../../src/utils/redisUtils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/utils/redisUtils')>()
  return {
    ...actual,
    getRedisEnv: vi.fn(), runRedis: vi.fn(), runRedisStrict: vi.fn(), getSubscriptions: vi.fn(), getStoredReminders: vi.fn(),
    updateStoredReminder: vi.fn(), addStoredReminder: vi.fn(), deleteStoredReminder: vi.fn(),
  }
})
vi.mock('../../src/utils/pushUtils', () => ({ initVapid: vi.fn(), dispatchWebPush: vi.fn() }))

const reminder = { id: 'r1', title: 'Title', body: 'Body', url: '/', isDefault: true }
function response() {
  const res = { code: 0, data: undefined as unknown, headers: {} as Record<string, string>,
    setHeader: vi.fn(function (this: any, key: string, value: string) { this.headers[key] = value; return this }),
    status: vi.fn(function (this: any, code: number) { this.code = code; return this }),
    json: vi.fn(function (this: any, data: unknown) { this.data = data; return this }),
  }
  return res
}
async function call(handler: typeof admin, req: object) {
  const res = response()
  await handler({ headers: {}, query: {}, ...req } as any, res as any)
  return res
}
const post = (body: object) => call(admin, { method: 'POST', headers: { 'x-admin-pin': '1234' }, body })
beforeEach(() => {
  vi.stubEnv('ADMIN_PIN', '1234')
  vi.stubEnv('CRON_SECRET', 'secret')
  vi.mocked(redis.getRedisEnv).mockReturnValue({ isConfigured: true })
  vi.mocked(redis.getSubscriptions).mockResolvedValue([])
  vi.mocked(redis.getStoredReminders).mockResolvedValue([reminder])
  vi.mocked(push.initVapid).mockReturnValue({ configured: true })
  vi.mocked(push.dispatchWebPush).mockResolvedValue({ sentCount: 2, prunedCount: 1, failedCount: 0 })
})
afterEach(() => vi.unstubAllEnvs())

describe('admin authorization and diagnostics', () => {
  it('rejects unsupported methods, query-string PINs, and missing or incorrect header PINs', async () => {
    expect((await call(admin, { method: 'DELETE' })).code).toBe(405)
    expect((await call(admin, { method: 'GET' })).code).toBe(401)
    expect((await call(admin, { method: 'GET', query: { pin: '1234' } })).code).toBe(401)
    expect((await call(admin, { method: 'GET', headers: { 'x-admin-pin': 'wrong' } })).code).toBe(401)
    vi.stubEnv('ADMIN_PIN', '')
    expect((await call(admin, { method: 'GET' })).code).toBe(500)
  })
  it('returns diagnostics and handles malformed subscription data', async () => {
    vi.mocked(redis.getSubscriptions).mockResolvedValue([
      JSON.stringify({ endpoint: 'https://fcm.googleapis.com/test' }), '{',
    ])
    const res = await call(admin, { method: 'GET', headers: { 'x-admin-pin': ' 1234 ' } })
    expect(res.code).toBe(200)
    expect(res.data).toMatchObject({ success: true, subscriberCount: 2,
      subscribersSample: [{ platform: 'Google Chrome / Android' }, { platform: 'Web Browser' }],
      reminders: [reminder] })
  })
  it('returns a safe diagnostic when Redis is unconfigured and 500 on runtime Redis failure', async () => {
    vi.mocked(redis.getRedisEnv).mockReturnValue({ isConfigured: false })
    expect((await call(admin, { method: 'GET', headers: { 'x-admin-pin': '1234' } })).data)
      .toMatchObject({ subscriberCount: 0, env: { redisConfigured: false } })
    expect((await post({ action: 'broadcast', title: 'A', body: 'B' })).code).toBe(500)

    vi.mocked(redis.getRedisEnv).mockReturnValue({ isConfigured: true })
    vi.mocked(redis.getSubscriptions).mockRejectedValueOnce(new Error('Redis SMEMBERS failed: WRONGPASS'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const errRes = await call(admin, { method: 'GET', headers: { 'x-admin-pin': '1234' } })
    expect(errRes.code).toBe(500)
    expect(errRes.data).toMatchObject({ success: false, error: 'Redis SMEMBERS failed: WRONGPASS' })
  })
})

describe('admin actions', () => {
  it('validates broadcast and VAPID configuration', async () => {
    expect((await post({ action: 'broadcast' })).code).toBe(400)
    expect((await post({ action: 'broadcast', title: 'A', body: 'B' })).data).toMatchObject({ sentCount: 0 })
    vi.mocked(push.initVapid).mockReturnValue({ configured: false, error: 'keys missing' })
    expect((await post({ action: 'trigger-cron' })).data).toEqual({ success: false, error: 'keys missing' })
  })
  it('dispatches broadcasts and logs counts', async () => {
    vi.mocked(redis.getSubscriptions).mockResolvedValue(['sub'])
    const res = await post({ action: 'broadcast', title: 'A', body: 'B', url: '/' })
    expect(res.data).toMatchObject({ success: true, sentCount: 2, prunedCount: 1 })
    expect(push.dispatchWebPush).toHaveBeenCalledWith(['sub'], { title: 'A', body: 'B', url: '/' })
    expect(redis.runRedis).toHaveBeenCalledWith(['SET', 'maamulat_last_broadcast_log', expect.any(String)])
  })
  it('triggers the default reminder', async () => {
    vi.mocked(redis.getSubscriptions).mockResolvedValue(['sub'])
    expect((await post({ action: 'trigger-cron' })).data).toMatchObject({ reminder, sentCount: 2 })
    expect(push.dispatchWebPush).toHaveBeenCalledWith(['sub'], reminder)
  })
  it('validates and saves reminder operations', async () => {
    vi.mocked(redis.updateStoredReminder).mockResolvedValue([reminder])
    vi.mocked(redis.addStoredReminder).mockResolvedValue([reminder])
    vi.mocked(redis.deleteStoredReminder).mockResolvedValue([reminder])
    for (const body of [
      { action: 'update-reminder' },
      { action: 'add-reminder', title: ' ' },
      { action: 'delete-reminder' },
      { action: 'unknown' },
    ]) expect((await post(body)).code).toBe(400)
    for (const body of [
      { action: 'update-reminder', reminder },
      { action: 'add-reminder', reminder },
      { action: 'delete-reminder', index: 0 },
    ]) expect((await post(body)).data).toMatchObject({ success: true })
    vi.mocked(redis.deleteStoredReminder).mockRejectedValueOnce(
      new redis.HttpError(400, 'You must keep at least one reminder')
    )
    expect((await post({ action: 'delete-reminder', id: 'r1' })).code).toBe(400)
    vi.mocked(redis.addStoredReminder).mockRejectedValueOnce(new Error('Redis SET failed: WRONGPASS'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const writeErr = await post({ action: 'add-reminder', reminder })
    expect(writeErr.code).toBe(500)
    expect(writeErr.data).toMatchObject({ success: false, error: 'Redis SET failed: WRONGPASS' })
  })
})

describe('cron endpoint', () => {
  it('computes PKT (UTC+5) date keys consistently across midnight boundaries', () => {
    expect(getPktDateKey(new Date('2026-12-25T16:00:00.000Z'))).toBe('2026-12-25')
    expect(getPktDateKey(new Date('2026-12-25T19:00:00.000Z'))).toBe('2026-12-26')
  })
  it('rejects unsupported methods, fails closed when CRON_SECRET is unset, and requires VAPID and Redis configuration', async () => {
    expect((await call(cron, { method: 'HEAD', headers: {} })).code).toBe(405)
    expect((await call(cron, { method: 'GET', headers: {} })).code).toBe(401)
    vi.stubEnv('CRON_SECRET', '')
    expect((await call(cron, { method: 'GET', headers: {} })).code).toBe(500)
    vi.stubEnv('CRON_SECRET', 'secret')
    vi.mocked(push.initVapid).mockReturnValue({ configured: false, error: 'no keys' })
    expect((await call(cron, { method: 'GET', headers: { authorization: 'Bearer secret' } })).code).toBe(500)
    vi.mocked(push.initVapid).mockReturnValue({ configured: true })
    vi.mocked(redis.getRedisEnv).mockReturnValue({ isConfigured: false })
    expect((await call(cron, { method: 'GET', headers: { authorization: 'Bearer secret' } })).code).toBe(500)
  })
  it('handles empty subscriptions, daily deduplication, force bypass and lock release on errors', async () => {
    const req = { method: 'GET', headers: { authorization: 'Bearer secret' } }
    const emptyRes = await call(cron, req)
    expect(emptyRes.headers['Cache-Control']).toBe('no-store')
    expect(emptyRes.data).toMatchObject({ sentCount: 0 })

    vi.mocked(redis.getSubscriptions).mockResolvedValue(['sub'])
    vi.mocked(redis.runRedisStrict).mockResolvedValueOnce('OK')
    vi.mocked(redis.runRedis).mockResolvedValueOnce('OK')
    const sentRes = await call(cron, req)
    expect(sentRes.data).toMatchObject({ success: true, sentCount: 2, reminder })
    expect(redis.runRedisStrict).toHaveBeenCalledWith(['SET', expect.stringMatching(/^maamulat_cron_sent_/), expect.any(String), 'EX', 86400, 'NX'])
    expect(redis.runRedis).toHaveBeenCalledWith(['SET', 'maamulat_last_cron_log', expect.any(String)])

    // Duplicate trigger on same PKT day is skipped cleanly with HTTP 200
    vi.mocked(redis.runRedisStrict).mockResolvedValueOnce(null)
    const skippedRes = await call(cron, req)
    expect(skippedRes.code).toBe(200)
    expect(skippedRes.data).toMatchObject({ success: true, skipped: true, sentCount: 0 })

    // Redis outage during lock acquisition returns 500 instead of silently skipping
    vi.mocked(redis.runRedisStrict).mockRejectedValueOnce(new Error('Redis SET failed: WRONGPASS'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const lockErrRes = await call(cron, req)
    expect(lockErrRes.code).toBe(500)
    expect(lockErrRes.data).toEqual({ success: false, error: 'Redis SET failed: WRONGPASS' })

    // Authenticated ?force=true bypasses daily lock for manual testing
    vi.mocked(redis.runRedis).mockResolvedValueOnce('OK')
    const forcedRes = await call(cron, { ...req, query: { force: 'true' } })
    expect(forcedRes.code).toBe(200)
    expect(forcedRes.data).toMatchObject({ success: true, sentCount: 2 })

    // Releases lock if every push fails so a retry can succeed
    vi.mocked(redis.runRedisStrict).mockResolvedValueOnce('OK')
    vi.mocked(redis.runRedis).mockResolvedValueOnce(1).mockResolvedValueOnce('OK')
    vi.mocked(push.dispatchWebPush).mockResolvedValueOnce({ sentCount: 0, prunedCount: 0, failedCount: 1 })
    await call(cron, req)
    expect(redis.runRedis).toHaveBeenCalledWith(['DEL', expect.stringMatching(/^maamulat_cron_sent_/)])

    // Releases lock if dispatch throws
    vi.mocked(redis.runRedisStrict).mockResolvedValueOnce('OK')
    vi.mocked(redis.runRedis).mockResolvedValueOnce(1)
    vi.mocked(push.dispatchWebPush).mockRejectedValueOnce(new Error('offline'))
    const errRes = await call(cron, req)
    expect(errRes.code).toBe(500)
    expect(errRes.data).toEqual({ success: false, error: 'offline' })
    expect(redis.runRedis).toHaveBeenCalledWith(['DEL', expect.stringMatching(/^maamulat_cron_sent_/)])
  })
  it('supports direct reminder targeting (?id=), rotation (?mode=rotate), and multi-schedule heartbeat (?mode=schedule)', async () => {
    const morning = {
      id: 'rem_morning', title: 'Morning', body: 'Adhkar', url: '/',
      scheduleEnabled: true, scheduleTimePkt: '06:00', scheduleDays: [0, 1, 2, 3, 4, 5, 6],
    }
    const friday = {
      id: 'rem_fri', title: 'Jumuah', body: 'Surah Kahf', url: '/',
      scheduleEnabled: true, scheduleTimePkt: '10:00', scheduleDays: [5],
    }
    const evening = {
      id: 'rem_evening', title: 'Evening', body: 'Maamulat', url: '/', isDefault: true,
      scheduleEnabled: true, scheduleTimePkt: '21:00', scheduleDays: [0, 1, 2, 3, 4, 5, 6],
    }
    vi.mocked(redis.getStoredReminders).mockResolvedValue([morning, friday, evening])
    vi.mocked(redis.getSubscriptions).mockResolvedValue(['sub'])

    // Pure schedule matching checks (2026-12-25 is Friday)
    const friMorningClock = getPktClock(new Date('2026-12-25T01:02:00.000Z')) // 06:02 PKT Fri
    expect(isReminderDue(morning, friMorningClock, 5)).toBe(true)
    expect(isReminderDue(friday, friMorningClock, 5)).toBe(false)
    const satMorning10Clock = getPktClock(new Date('2026-12-26T05:00:00.000Z')) // 10:00 PKT Sat
    expect(isReminderDue(friday, satMorning10Clock, 5)).toBe(false)

    // Direct ?id= targeting
    const headers = { authorization: 'Bearer secret' }
    expect((await call(cron, { method: 'GET', headers, query: { id: 'missing' } })).code).toBe(404)
    vi.mocked(redis.runRedisStrict).mockResolvedValueOnce('OK')
    vi.mocked(redis.runRedis).mockResolvedValueOnce('OK')
    const byIdRes = await call(cron, { method: 'GET', headers, query: { id: 'rem_morning' } })
    expect(byIdRes.code).toBe(200)
    expect(byIdRes.data).toMatchObject({ success: true, reminderId: 'rem_morning', sentCount: 2 })

    // ?mode=rotate
    vi.mocked(redis.runRedisStrict).mockResolvedValueOnce('OK')
    vi.mocked(redis.runRedis).mockResolvedValueOnce('OK')
    const rotateRes = await call(cron, { method: 'GET', headers, query: { mode: 'rotate' } })
    expect(rotateRes.code).toBe(200)
    expect(rotateRes.data).toMatchObject({ success: true, sentCount: 2 })

    // ?mode=schedule checks each subscriber's local timezone independently
    const pkSub = JSON.stringify({ endpoint: 'https://push.example/pk', timezone: 'Asia/Karachi' })
    const klSub = JSON.stringify({ endpoint: 'https://push.example/kl', timezone: 'Asia/Kuala_Lumpur' })
    const legacySub = JSON.stringify({ endpoint: 'https://push.example/legacy' }) // defaults to Asia/Karachi
    vi.mocked(redis.getSubscriptions).mockResolvedValue([pkSub, klSub, legacySub])

    expect(isValidTimeZone('Asia/Kuala_Lumpur')).toBe(true)
    expect(isValidTimeZone('Not/A_Zone')).toBe(false)
    expect(normalizeTimeZone('Not/A_Zone')).toBe('Asia/Karachi')
    expect(groupSubscriptionsByTimezone([pkSub, klSub, legacySub]).get('Asia/Karachi')).toEqual([pkSub, legacySub])
    expect(groupSubscriptionsByTimezone([pkSub, klSub, legacySub]).get('Asia/Kuala_Lumpur')).toEqual([klSub])

    // At 13:00 UTC: 21:00 (9 PM) in Kuala Lumpur, 18:00 (6 PM) in Karachi -> ONLY KL gets the 9 PM reminder!
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-25T13:00:00.000Z'))
    expect(getLocalClock('Asia/Kuala_Lumpur')).toMatchObject({ dateLocal: '2026-12-25', timeLocal: '21:00', dayOfWeek: 5 })
    expect(getLocalClock('Asia/Karachi')).toMatchObject({ dateLocal: '2026-12-25', timeLocal: '18:00', dayOfWeek: 5 })
    vi.mocked(push.dispatchWebPush).mockClear()
    vi.mocked(redis.runRedisStrict).mockResolvedValueOnce('OK')
    vi.mocked(redis.runRedis).mockResolvedValueOnce('OK')
    const klDueRes = await call(cron, { method: 'GET', headers, query: { mode: 'schedule' } })
    expect(klDueRes.code).toBe(200)
    expect(klDueRes.data).toMatchObject({
      success: true, mode: 'schedule', checkedTimezones: 2, dueCount: 1, dispatchedCount: 1,
      results: [expect.objectContaining({ id: 'rem_evening', timeZone: 'Asia/Kuala_Lumpur', skipped: false })],
    })
    expect(push.dispatchWebPush).toHaveBeenCalledTimes(1)
    expect(push.dispatchWebPush).toHaveBeenCalledWith([klSub], evening)
    expect(redis.runRedisStrict).toHaveBeenCalledWith([
      'SET', 'maamulat_cron_sent_2026-12-25_rem_evening_21:00_Asia/Kuala_Lumpur', expect.any(String), 'EX', 86400, 'NX',
    ])

    // At 16:00 UTC: 21:00 (9 PM) in Karachi, 00:00 (12 AM Sat) in KL -> ONLY PK (+ legacy) get the 9 PM reminder!
    vi.setSystemTime(new Date('2026-12-25T16:00:00.000Z'))
    vi.mocked(push.dispatchWebPush).mockClear()
    vi.mocked(redis.runRedisStrict).mockResolvedValueOnce('OK')
    vi.mocked(redis.runRedis).mockResolvedValueOnce('OK')
    const pkDueRes = await call(cron, { method: 'GET', headers, query: { mode: 'schedule' } })
    expect(pkDueRes.code).toBe(200)
    expect(pkDueRes.data).toMatchObject({
      success: true, mode: 'schedule', checkedTimezones: 2, dueCount: 1, dispatchedCount: 1,
      results: [expect.objectContaining({ id: 'rem_evening', timeZone: 'Asia/Karachi', skipped: false })],
    })
    expect(push.dispatchWebPush).toHaveBeenCalledTimes(1)
    expect(push.dispatchWebPush).toHaveBeenCalledWith([pkSub, legacySub], evening)
    expect(redis.runRedisStrict).toHaveBeenCalledWith([
      'SET', 'maamulat_cron_sent_2026-12-25_rem_evening_21:00_Asia/Karachi', expect.any(String), 'EX', 86400, 'NX',
    ])

    // At 03:00 UTC (08:00 PKT, 11:00 KL): nothing due in either timezone
    vi.setSystemTime(new Date('2026-12-25T03:00:00.000Z'))
    vi.mocked(push.dispatchWebPush).mockClear()
    const idleRes = await call(cron, { method: 'GET', headers, query: { mode: 'schedule' } })
    expect(idleRes.code).toBe(200)
    expect(idleRes.data).toMatchObject({ success: true, mode: 'schedule', checkedTimezones: 2, dueCount: 0, sentCount: 0 })
    expect(push.dispatchWebPush).not.toHaveBeenCalled()

    // Midnight wrap-around: reminder at 23:58 Friday checked at 00:01 Saturday matches Friday's slot & lock key
    const lateFriday = {
      id: 'rem_late', title: 'Late', body: 'Wrap', url: '/',
      scheduleEnabled: true, scheduleTimePkt: '23:58', scheduleDays: [5],
    }
    const satAfterMidnight = getPktClock(new Date('2026-12-25T19:01:00.000Z')) // 00:01 PKT Sat
    expect(getDueReminderDateOffset(lateFriday, satAfterMidnight, 5)).toBe(-1)
    expect(isReminderDue(lateFriday, satAfterMidnight, 5)).toBe(true)
    vi.mocked(redis.getStoredReminders).mockResolvedValue([lateFriday])
    vi.mocked(redis.getSubscriptions).mockResolvedValue([pkSub])
    vi.setSystemTime(new Date('2026-12-25T19:01:00.000Z'))
    vi.mocked(redis.runRedisStrict).mockResolvedValueOnce('OK')
    vi.mocked(redis.runRedis).mockResolvedValueOnce('OK')
    const wrapRes = await call(cron, { method: 'GET', headers, query: { mode: 'schedule' } })
    expect(wrapRes.code).toBe(200)
    expect(redis.runRedisStrict).toHaveBeenCalledWith([
      'SET', 'maamulat_cron_sent_2026-12-25_rem_late_23:58_Asia/Karachi', expect.any(String), 'EX', 86400, 'NX',
    ])
    vi.useRealTimers()
  })
})
