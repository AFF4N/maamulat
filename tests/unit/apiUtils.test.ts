import { afterEach, describe, expect, it, vi } from 'vitest'
import { adminPost, parseJsonResponse } from '../../src/utils/apiUtils'

afterEach(() => vi.unstubAllGlobals())

describe('apiUtils', () => {
  it('parses JSON, preserves short plain-text errors, and hides HTML or oversized bodies', async () => {
    const res = (body: string) => ({ text: async () => body }) as Response
    await expect(parseJsonResponse(res('{"ok":true}'))).resolves.toEqual({ ok: true })
    await expect(parseJsonResponse(res('Rate limit exceeded'), 'Fallback')).resolves.toEqual({
      error: 'Rate limit exceeded',
    })
    await expect(parseJsonResponse(res('<!DOCTYPE html><html><body>502 Bad Gateway</body></html>'), 'Fallback')).resolves.toEqual({
      error: 'Fallback',
    })
    await expect(parseJsonResponse(res('   '), 'Fallback')).resolves.toEqual({ error: 'Fallback' })
    await expect(parseJsonResponse(res('x'.repeat(250)), 'Fallback')).resolves.toEqual({ error: 'Fallback' })
  })

  it('sends authenticated admin POST requests with x-admin-pin header only', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => '{"success":true}',
    })
    vi.stubGlobal('fetch', fetchMock)

    const result = await adminPost('1234', { action: 'trigger-cron' }, 'Failed')
    expect(result).toEqual({ ok: true, status: 200, data: { success: true } })
    expect(fetchMock).toHaveBeenCalledWith('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-pin': '1234' },
      body: JSON.stringify({ action: 'trigger-cron' }),
    })
  })
})
