import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

async function load(key = 'AQID') {
  vi.resetModules()
  vi.stubEnv('VITE_VAPID_PUBLIC_KEY', key)
  return import('../../src/utils/notificationUtils')
}

beforeEach(() => {
  vi.stubGlobal('PushManager', class {})
  vi.stubGlobal('Notification', { permission: 'granted', requestPermission: vi.fn().mockResolvedValue('granted') })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  Reflect.deleteProperty(navigator, 'serviceWorker')
})

function serviceWorker(subscription: any = null) {
  const pushManager = { getSubscription: vi.fn().mockResolvedValue(subscription),
    subscribe: vi.fn().mockResolvedValue(subscription) }
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true, value: { ready: Promise.resolve({ pushManager }) },
  })
  return pushManager
}

describe('browser notifications', () => {
  it('detects unsupported browsers', async () => {
    const utils = await load()
    expect(utils.isPushNotificationSupported()).toBe(false)
    expect(utils.getNotificationPermissionState()).toBe('unsupported')
    expect(await utils.subscribeToPushNotifications()).toMatchObject({ success: false })
    expect(await utils.unsubscribeFromPushNotifications()).toBe(false)
    expect(await utils.checkIsSubscribed()).toBe(false)
  })
  it('requires a public key and granted permission', async () => {
    serviceWorker()
    const noKey = await load('')
    expect((await noKey.subscribeToPushNotifications()).error).toContain('not configured')
    const utils = await load()
    vi.mocked(Notification.requestPermission).mockResolvedValueOnce('denied')
    expect((await utils.subscribeToPushNotifications()).error).toContain('denied')
  })
  it('creates, syncs, checks and removes a subscription', async () => {
    const subscription = { endpoint: 'https://push.example', toJSON: () => ({ endpoint: 'https://push.example' }),
      unsubscribe: vi.fn().mockResolvedValue(true) }
    const manager = serviceWorker()
    manager.subscribe.mockResolvedValue(subscription)
    const fetchMock = vi.fn().mockResolvedValue({ ok: true })
    vi.stubGlobal('fetch', fetchMock)
    const utils = await load()
    expect(await utils.subscribeToPushNotifications()).toEqual({ success: true, subscription })
    expect(manager.subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: new Uint8Array([1, 2, 3]) })
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
      action: 'subscribe',
      timezone: expect.any(String),
    })
    expect(localStorage.getItem('maamulat_push_enabled')).toBe('true')
    expect(localStorage.getItem('maamulat_push_timezone')).toBeTruthy()
    manager.getSubscription.mockResolvedValue(subscription)
    expect(await utils.checkIsSubscribed()).toBe(true)

    // No network sync when timezone is already up to date, syncs once if changed
    expect(await utils.syncPushSubscriptionTimezone()).toBe(false)
    localStorage.setItem('maamulat_push_timezone', 'Europe/London')
    expect(await utils.syncPushSubscriptionTimezone()).toBe(true)

    expect(await utils.unsubscribeFromPushNotifications()).toBe(true)
    expect(subscription.unsubscribe).toHaveBeenCalledOnce()
    expect(JSON.parse(fetchMock.mock.calls.at(-1)![1].body)).toMatchObject({ action: 'unsubscribe', endpoint: subscription.endpoint })
    expect(localStorage.getItem('maamulat_push_enabled')).toBeNull()
    expect(localStorage.getItem('maamulat_push_timezone')).toBeNull()
  })
  it('fails loudly when /api/subscribe returns an error', async () => {
    const subscription = { endpoint: 'https://push.example', toJSON: () => ({ endpoint: 'https://push.example' }) }
    const manager = serviceWorker()
    manager.subscribe.mockResolvedValue(subscription)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      text: async () => JSON.stringify({ success: false, error: 'Failed to update subscription.' }),
    }))
    const utils = await load()
    expect(await utils.subscribeToPushNotifications()).toEqual({
      success: false,
      error: 'Failed to update subscription.',
    })
    expect(localStorage.getItem('maamulat_push_enabled')).toBeNull()
    expect(localStorage.getItem('maamulat_push_timezone')).toBeNull()
  })
  it('handles service worker failures', async () => {
    const manager = serviceWorker()
    manager.getSubscription.mockRejectedValue(new Error('worker failed'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const utils = await load()
    expect(await utils.checkIsSubscribed()).toBe(false)
    expect(await utils.unsubscribeFromPushNotifications()).toBe(false)
    expect(await utils.subscribeToPushNotifications()).toEqual({ success: false, error: 'worker failed' })
  })
})
