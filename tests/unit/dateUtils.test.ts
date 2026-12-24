import { describe, expect, it, vi } from 'vitest'
import * as dates from '../../src/utils/dateUtils'

describe('local calendar dates', () => {
  it('uses the local calendar for today', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 0, 2, 23, 59))
    expect(dates.getTodayLocalDateString()).toBe('2026-01-02')
  })
  it.each([
    ['2024-03-01', '2024-02-29'], ['2026-01-01', '2025-12-31'],
    ['2026-05-01', '2026-04-30'],
  ])('finds the previous day of %s', (input, expected) => {
    expect(dates.getYesterdayLocalDateString(input)).toBe(expected)
  })
  it.each([
    ['2024-02-28', 2, '2024-03-01'], ['2026-01-01', -1, '2025-12-31'],
    ['2026-12-31', 1, '2027-01-01'], ['2026-03-08', 1, '2026-03-09'],
  ])('adds calendar days to %s', (input, n, expected) => {
    expect(dates.addDays(input, n)).toBe(expected)
    expect(dates.getDayDifference(expected, input)).toBe(n)
    expect(dates.getDayDifference(input, expected)).toBe(-n)
  })
  it('formats dates and weekdays', () => {
    expect(dates.formatUrduDate('2026-03-01')).toBe('01 مارچ 2026')
    expect(dates.formatUrduDate('invalid')).toBe('invalid')
    expect(dates.formatUrduDate('2026-13-01')).toBe('01 13 2026')
    expect(dates.getUrduDayName('2026-03-01')).toBe('اتوار')
    expect(dates.formatEnglishDate('2026-03-01')).toContain('Sunday')
    expect(dates.formatShortDate('2026-03-01')).toBe('Mar 1')
  })
  it('formats Hijri dates and applies the adjustment consistently', () => {
    expect(dates.formatHijriDate('2026-03-01', 1)).toBe(dates.formatHijriDate('2026-03-02'))
    expect(dates.formatUrduHijriDate('2026-03-01', -1)).toBe(dates.formatUrduHijriDate('2026-02-28'))
    expect(dates.formatHijriDate('bad')).toBe('')
    expect(dates.formatUrduHijriDate('bad')).toBe('')
    expect(dates.isRamadanDate('2026-03-01')).toBe(true)
    expect(dates.isRamadanDate('2026-06-01')).toBe(false)
    expect(dates.isRamadanDate('2026-06-01', 1)).toBe(false)
    expect(dates.isRamadanDate('bad')).toBe(false)
    expect(dates.RAMADAN_HASANAT_MULTIPLIER).toBe(70)
  })
})

describe('time conversion', () => {
  it.each([
    ['12:00 AM', 0], ['12:00 PM', 720], ['1:05 pm', 785],
    ['23:59', 1439], ['05:00', 300], ['\u200E 11:30 PM\u200F', 1410],
    ['00:00', 0], ['24:00', null], ['13:00 PM', null], ['0:15 AM', null],
    ['12:60', null], ['--', null], ['', null], ['no time', null], ['5:3', null],
  ])('parses %s', (input, expected) => {
    expect(dates.parseTimeToMinutes(input)).toBe(expected)
  })
  it('normalizes times and honors fallback values', () => {
    expect(dates.to24HourTime('12:15 AM')).toBe('00:15')
    expect(dates.to24HourTime('1:05 PM')).toBe('13:05')
    expect(dates.to24HourTime('bad', '05:00 AM')).toBe('05:00')
    expect(dates.to24HourTime('bad', 'bad')).toBe('23:30')
    expect(dates.format12HourTime('00:00')).toBe('12:00 AM')
    expect(dates.format12HourTime('13:05')).toBe('01:05 PM')
    expect(dates.format12HourTime('--')).toBe('--')
    expect(dates.format12HourTime('bad', 'bad')).toBe('bad')
  })
  it('wraps shifts across midnight in both directions', () => {
    expect(dates.shiftTimeByMinutes('11:45 PM', 30)).toBe('12:15 AM')
    expect(dates.shiftTimeByMinutes('12:00 AM', -15)).toBe('11:45 PM')
    expect(dates.shiftTimeByMinutes('bad', 15, '05:00 AM')).toBe('05:15 AM')
  })
})
