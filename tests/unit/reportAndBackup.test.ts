import { describe, expect, it, vi } from 'vitest'
import { buildWhatsAppLink, generateWhatsAppReport, getReportForDayRecord } from '../../src/utils/reportGenerator'
import { exportBackupJSON, readUploadedFileAsText, validateBackupJSON } from '../../src/utils/backupUtils'
import { parseJsonResponse } from '../../src/utils/apiUtils'
import { category, record, state, task } from '../fixtures'

describe('reports', () => {
  it('includes visible tasks, count suffixes, prayer count and times', () => {
    const report = generateWhatsAppReport(state({
      tasks: [task({ completed: true, baseHasanat: 2, targetCount: 100 }),
        task({ id: 'hidden', urduTitle: 'Hidden', hidden: true }),
        task({ id: 'excluded', urduTitle: 'Excluded', excludeFromReport: true })],
    }))
    expect(report).toContain('3/40')
    expect(report).toContain('نماز ۱۰۰ ✅')
    expect(report).toContain('تکبیر اولی 2/5')
    expect(report).toContain('\u200E11:30')
    expect(report).not.toContain('Hidden')
    expect(report).not.toContain('Excluded')
  })
  it('omits empty and hidden categories and respects hidden Sleep & Wake section', () => {
    const report = generateWhatsAppReport(state({
      categories: [category({ hidden: true }), category({ id: 'empty' })],
      showSleepWakeCard: false,
    }))
    expect(report).not.toContain('*🕌 نماز*')
    expect(report).not.toContain('سونے اور جاگنے کا وقت')
  })
  it('prefers saved reports, regenerates snapshots, and supports legacy summaries', () => {
    expect(getReportForDayRecord(record({ reportText: 'saved' }), state())).toBe('saved')
    const snapshot = getReportForDayRecord(record({ tasks: [task({ urduTitle: 'snapshot' })] }), state())
    expect(snapshot).toContain('snapshot')
    expect(snapshot).toContain('2/40')
    const legacy = getReportForDayRecord(record(), state())
    expect(legacy).toContain('3/5')
    expect(legacy).toContain('+300')
  })
  it('sanitizes phone numbers and encodes message text', () => {
    expect(buildWhatsAppLink('+92 123-456', 'Hello & السلام')).toBe(
      'https://wa.me/92123456?text=' + encodeURIComponent('Hello & السلام'))
    expect(buildWhatsAppLink('', 'hi')).toBe('https://wa.me/?text=hi')
  })
})

describe('backup and response parsing', () => {
  it('validates backup shape and reports malformed JSON', () => {
    const backup = state()
    expect(validateBackupJSON(JSON.stringify(backup))).toEqual({ valid: true, state: backup })
    expect(validateBackupJSON('null').valid).toBe(false)
    expect(validateBackupJSON('{"tasks":[]}').error).toContain('missing tasks')
    expect(validateBackupJSON('{').error).toContain('Failed to read JSON')
  })
  it('reads modern files', async () => {
    const file = { text: vi.fn().mockResolvedValue('contents') } as unknown as File
    await expect(readUploadedFileAsText(file)).resolves.toBe('contents')
  })
  it('shares a JSON file when supported', async () => {
    const share = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { canShare: () => true, share })
    await expect(exportBackupJSON(state())).resolves.toEqual({ success: true, method: 'share' })
    expect(share.mock.calls[0][0].files[0].name).toBe('maamulat-backup-2026-03-02.json')
    vi.unstubAllGlobals()
  })
  it('treats a cancelled share as cancellation', async () => {
    vi.stubGlobal('navigator', { canShare: () => true, share: vi.fn().mockRejectedValue({ name: 'AbortError' }) })
    await expect(exportBackupJSON(state())).resolves.toEqual({ success: true, method: 'share', cancelled: true })
    vi.unstubAllGlobals()
  })
  it('downloads when sharing is unavailable and cleans up the object URL', async () => {
    vi.useFakeTimers()
    const create = vi.fn().mockReturnValue('blob:backup')
    const revoke = vi.fn()
    vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: create, revokeObjectURL: revoke }))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    await expect(exportBackupJSON(state())).resolves.toEqual({ success: true, method: 'download' })
    expect(click).toHaveBeenCalledOnce()
    expect(document.querySelector('a[download]')).toBeInTheDocument()
    vi.advanceTimersByTime(1500)
    expect(revoke).toHaveBeenCalledWith('blob:backup')
    expect(document.querySelector('a[download]')).not.toBeInTheDocument()
    vi.unstubAllGlobals()
  })
  it('parses JSON and gracefully returns plain text or fallback errors', async () => {
    await expect(parseJsonResponse(new Response('{"ok":true}'))).resolves.toEqual({ ok: true })
    await expect(parseJsonResponse(new Response('  failure  '))).resolves.toEqual({ error: 'failure' })
    await expect(parseJsonResponse(new Response(''), 'fallback')).resolves.toEqual({ error: 'fallback' })
  })
})

describe('backup fallback paths', () => {
  it('uses FileReader for browsers without File.text', async () => {
    const file = new Blob(['backup content'], { type: 'application/json' }) as File
    Object.defineProperty(file, 'text', { value: undefined })
    await expect(readUploadedFileAsText(file)).resolves.toBe('backup content')
  })
  it('copies JSON when downloads fail', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(exportBackupJSON(state())).resolves.toEqual({ success: true, method: 'copy' })
    expect(JSON.parse(writeText.mock.calls[0][0])).toMatchObject({ version: 2 })
    vi.unstubAllGlobals()
  })
  it('reports failure when no export mechanism works', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(Error('denied')) } })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(exportBackupJSON(state())).resolves.toMatchObject({ success: false, error: 'Unable to export backup.' })
    vi.unstubAllGlobals()
  })
})
