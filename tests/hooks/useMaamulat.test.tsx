import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import confetti from 'canvas-confetti'
import { useMaamulat } from '../../src/hooks/useMaamulat'
import { category, record, state, task } from '../fixtures'

vi.mock('canvas-confetti', () => ({ default: vi.fn() }))

const KEY = 'maamulat_state_v2'
const today = '2026-06-02'
function seed(overrides = {}) {
  localStorage.setItem(KEY, JSON.stringify(state({ todayDate: today, ...overrides })))
}
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 5, 2, 12))
})

describe('initialization and persistence', () => {
  it('creates defaults and reads a contact from the URL', () => {
    window.history.replaceState({}, '', '/?murrabi=92123')
    const { result } = renderHook(() => useMaamulat())
    expect(result.current.state.todayDate).toBe(today)
    expect(result.current.state.sleepTime).toBe('09:00 PM')
    expect(result.current.state.wakeTime).toBe('03:00 AM')
    expect(result.current.state.murrabiContact).toBe('92123')
    expect(result.current.state.tasks.length).toBeGreaterThan(0)
    expect(JSON.parse(localStorage.getItem(KEY)!).version).toBe(2)
  })
  it('migrates legacy goal fields and preserves custom tasks', () => {
    const legacy = { ...state({ todayDate: today }), goalDay: undefined, goalMaxDays: undefined,
      chillaDay: 9, chillaMaxDays: 21, categories: [], tasks: [task({ id: 'custom', completed: true })] }
    localStorage.setItem(KEY, JSON.stringify(legacy))
    const { result } = renderHook(() => useMaamulat())
    expect(result.current.state.goalDay).toBe(9)
    expect(result.current.state.goalMaxDays).toBe(21)
    expect(result.current.state.categories.length).toBeGreaterThan(0)
    expect(result.current.state.tasks[0]).toMatchObject({ id: 'custom', completed: true })
  })
  it('recovers from corrupt storage', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    localStorage.setItem(KEY, '{')
    const { result } = renderHook(() => useMaamulat())
    expect(result.current.state.todayDate).toBe(today)
    expect(result.current.state.tasks.length).toBeGreaterThan(0)
  })
  it('persists toggles, timestamps and earned points, fires confetti ignoring hidden tasks, and reverses them', () => {
    vi.mocked(confetti).mockClear()
    seed({ totalHasanat: 0, tasks: [task(), task({ id: 'hidden', hidden: true })] })
    const { result } = renderHook(() => useMaamulat())
    act(() => result.current.toggleTask('task-1'))
    expect(result.current.state.tasks[0]).toMatchObject({ completed: true, completedAt: expect.any(String) })
    expect(result.current.state.totalHasanat).toBe(100)
    expect(result.current.completionPercentage).toBe(100)
    expect(confetti).toHaveBeenCalledOnce()
    expect(JSON.parse(localStorage.getItem(KEY)!).totalHasanat).toBe(100)
    act(() => result.current.toggleTask('task-1'))
    expect(result.current.state.totalHasanat).toBe(0)
    expect(result.current.state.tasks[0].completedAt).toBeUndefined()
    act(() => result.current.toggleTask('missing'))
    expect(result.current.state.tasks).toHaveLength(2)
  })
  it('applies the Ramadan multiplier to earned points', () => {
    vi.setSystemTime(new Date(2026, 2, 1, 12))
    seed({ todayDate: '2026-03-01', totalHasanat: 0 })
    const { result } = renderHook(() => useMaamulat())
    act(() => result.current.toggleTask('task-1'))
    expect(result.current.isRamadan).toBe(true)
    expect(result.current.state.totalHasanat).toBe(7000)
    expect(result.current.todayEarnedHasanat).toBe(7000)
  })
})

describe('daily controls', () => {
  it('clamps counters and goal settings and trims contact', () => {
    seed()
    const { result } = renderHook(() => useMaamulat())
    act(() => {
      result.current.adjustTakbeerOola(20)
      result.current.setGoalTargetDays(900)
      result.current.setGoalCurrentDay(0)
      result.current.setHijriAdjustment(-8)
      result.current.setMurrabiContact('  123  ')
      result.current.setSleepTime('10:00 PM')
      result.current.setWakeTime('04:00 AM')
    })
    expect(result.current.state).toMatchObject({
      takbeerOola: 5, goalMaxDays: 365, goalDay: 1, hijriAdjustment: -3,
      murrabiContact: '123', sleepTime: '10:00 PM', wakeTime: '04:00 AM',
    })
    act(() => { result.current.adjustTakbeerOola(-20); result.current.setMurrabiContact(' ') })
    expect(result.current.state.takbeerOola).toBe(0)
    expect(result.current.state.murrabiContact).toBeUndefined()
  })
  it('updates measures and adjusts points for completed tasks', () => {
    seed({ totalHasanat: 100, tasks: [task({ completed: true })] })
    const { result } = renderHook(() => useMaamulat())
    act(() => result.current.updateTaskMeasure('task-1', '  2 pages  '))
    expect(result.current.state.tasks[0]).toMatchObject({ customMeasure: '2 pages', hasanat: 10800 })
    expect(result.current.state.totalHasanat).toBe(10800)
  })
  it('replaces categories and resets daily checks', () => {
    seed({ tasks: [task({ completed: true, completedAt: 'stamp' })] })
    const { result } = renderHook(() => useMaamulat())
    act(() => result.current.updateCategoriesAndTasks([category({ id: 'custom' })], [task({ completed: true })]))
    expect(result.current.state.categories[0].id).toBe('custom')
    act(() => result.current.resetToday())
    expect(result.current.state.tasks[0].completed).toBe(false)
    expect(result.current.state.takbeerOola).toBe(0)
    expect(result.current.state.sleepTime).toBe('09:00 PM')
    expect(result.current.state.wakeTime).toBe('03:00 AM')
    act(() => result.current.resetCategoriesAndTasksToDefault())
    expect(result.current.state.categories[0].id).toBe('salah')
  })
  it('can synchronize goals with the historical streak', () => {
    seed({ history: [record({ date: '2026-06-01' })] })
    const { result } = renderHook(() => useMaamulat())
    act(() => result.current.setSyncGoalWithStreak(true))
    expect(result.current.state.goalDay).toBe(2)
    act(() => result.current.setSyncGoalWithStreak(false))
    expect(result.current.state.syncGoalWithStreak).toBe(false)
  })
})

describe('history and rollover', () => {
  it('edits a historical snapshot without changing today tasks', () => {
    seed({ totalHasanat: 0, history: [record({ date: '2026-06-01', tasks: [task()],
      completedCount: 0, totalCount: 1, status: 'missed', hasanatEarned: 0 })] })
    const { result } = renderHook(() => useMaamulat())
    act(() => result.current.setSelectedDate('2026-06-01'))
    expect(result.current.isViewingPastDay).toBe(true)
    act(() => {
      result.current.toggleTask('task-1')
      result.current.adjustTakbeerOola(10)
      result.current.setSleepTime('09:00 PM')
      result.current.setWakeTime('06:00 AM')
    })
    const past = result.current.state.history[0]
    expect(past).toMatchObject({ completedCount: 1, totalCount: 1, status: 'completed',
      hasanatEarned: 100, takbeerOola: 5, sleepTime: '09:00 PM', wakeTime: '06:00 AM' })
    expect(past.reportText).toContain('5/5')
    expect(result.current.state.tasks[0].completed).toBe(false)
    act(() => result.current.setSelectedDate(today))
    expect(result.current.isViewingPastDay).toBe(false)
  })
  it('snapshots and resets on the next day', () => {
    seed({ tasks: [task({ completed: true })], goalDay: 40, sleepTime: '10:15 PM', wakeTime: '04:30 AM' })
    const { result } = renderHook(() => useMaamulat())
    act(() => result.current.simulateNextDay())
    expect(result.current.state.todayDate).toBe('2026-06-03')
    expect(result.current.state.goalDay).toBe(41)
    expect(result.current.state.history[0]).toMatchObject({
      date: today, status: 'completed', hasanatEarned: 100, sleepTime: '10:15 PM', wakeTime: '04:30 AM',
    })
    expect(result.current.state.tasks[0].completed).toBe(false)
    expect(result.current.state.takbeerOola).toBe(0)
    expect(result.current.state.sleepTime).toBe('09:00 PM')
    expect(result.current.state.wakeTime).toBe('03:00 AM')
  })
  it('applies customized default sleep/wake times on rollover and respects disabling the section', () => {
    seed({ sleepTime: '09:00 PM', wakeTime: '03:00 AM', defaultSleepTime: '09:00 PM', defaultWakeTime: '03:00 AM' })
    const { result } = renderHook(() => useMaamulat())
    act(() => {
      result.current.updateCategoriesAndTasks(
        result.current.state.categories,
        result.current.state.tasks,
        { enabled: true, defaultSleepTime: '10:30 PM', defaultWakeTime: '04:30 AM' }
      )
    })
    expect(result.current.state.sleepTime).toBe('10:30 PM')
    expect(result.current.state.wakeTime).toBe('04:30 AM')

    // Change today's times, then roll over -> next day auto-selects customized defaults
    act(() => {
      result.current.setSleepTime('11:45 PM')
      result.current.setWakeTime('06:00 AM')
    })
    act(() => result.current.simulateNextDay())
    expect(result.current.state.history[0]).toMatchObject({ sleepTime: '11:45 PM', wakeTime: '06:00 AM' })
    expect(result.current.state.sleepTime).toBe('10:30 PM')
    expect(result.current.state.wakeTime).toBe('04:30 AM')
  })
  it('backfills missed days and resets synced goals after a gap', () => {
    seed({ todayDate: '2026-05-30', syncGoalWithStreak: true, goalDay: 8,
      tasks: [task({ completed: true })] })
    const { result } = renderHook(() => useMaamulat())
    expect(result.current.state.history.map(r => r.date)).toEqual([
      '2026-06-01', '2026-05-31', '2026-05-30',
    ])
    expect(result.current.state.history[0].status).toBe('missed')
    expect(result.current.state.goalDay).toBe(1)
  })
  it('checks for midnight while mounted', () => {
    seed()
    const { result, unmount } = renderHook(() => useMaamulat())
    vi.setSystemTime(new Date(2026, 5, 3, 0, 0))
    act(() => vi.advanceTimersByTime(60000))
    expect(result.current.state.todayDate).toBe('2026-06-03')
    unmount()
  })
  it('validates and restores backups with defaults, legacy fields, safe links, and bounded rollover', () => {
    seed()
    const { result } = renderHook(() => useMaamulat())
    expect(() => result.current.restoreBackup(state({ tasks: [] }))).toThrow('Missing tasks')
    act(() => result.current.restoreBackup({
      ...state({
        todayDate: today,
        categories: [],
        tasks: [task({ linkUrl: 'javascript:alert(1)' }), task({ id: 'safe', linkUrl: 'https://example.com' })],
      }),
      goalDay: undefined,
      chillaDay: 6,
    } as unknown as ReturnType<typeof state>))
    expect(result.current.state.goalDay).toBe(6)
    expect(result.current.state.categories.length).toBeGreaterThan(0)
    expect(result.current.state.tasks[0].linkUrl).toBeUndefined()
    expect(result.current.state.tasks[1].linkUrl).toBe('https://example.com')

    // Very old backup caps backfilled history cleanly at 90 days
    act(() => result.current.restoreBackup(state({ todayDate: '2024-01-01', tasks: [task({ completed: true })] })))
    expect(result.current.state.todayDate).toBe(today)
    expect(result.current.state.history).toHaveLength(90)
  })
  it('does not wipe today tasks on a backward clock or timezone jump', () => {
    seed({ todayDate: '2026-06-03', goalDay: 5, tasks: [task({ completed: true })] })
    const { result } = renderHook(() => useMaamulat())
    expect(result.current.state.todayDate).toBe('2026-06-03')
    expect(result.current.state.goalDay).toBe(5)
    expect(result.current.state.tasks[0].completed).toBe(true)
    expect(result.current.state.history).toEqual([])
  })
})

describe('legacy data and history edge cases', () => {
  it('upgrades legacy dhikr counts while preserving customized rewards', () => {
    seed({ categories: [{ ...category({ id: 'dhikr_morning' }), urdu: 'ذکر صبح (۱۰۰ مرتبہ)', english: 'Morning Dhikr (100x)' }],
      tasks: [
        task({ id: 'istighfar_morning', englishTitle: 'Astaghfirullah (150x)', urduTitle: 'استغفار (۱۵۰)', hasanat: 1000 }),
        task({ id: 'durood_morning', englishTitle: 'Durood Sharif (200x)', urduTitle: 'درود شریف',
          hasanat: 9876, targetCount: 200 }),
      ] })
    const { result } = renderHook(() => useMaamulat())
    expect(result.current.state.categories[0]).toMatchObject({ english: 'Morning Dhikr', urdu: 'ذکر صبح' })
    expect(result.current.state.tasks[0]).toMatchObject({
      englishTitle: 'Astaghfirullah', urduTitle: 'استغفار', baseHasanat: 10, targetCount: 150, hasanat: 1500,
    })
    expect(result.current.state.tasks[1].hasanat).toBe(9876)
  })
  it('edits a legacy history record using the current task template', () => {
    seed({ totalHasanat: 0, history: [record({ date: '2026-06-01', completedCount: 0, status: 'missed' })] })
    const { result } = renderHook(() => useMaamulat())
    act(() => result.current.setSelectedDate('2026-06-01'))
    act(() => result.current.toggleTask('task-1'))
    expect(result.current.state.history[0]).toMatchObject({ completedCount: 1, status: 'completed',
      hasanatEarned: 100, tasks: [expect.objectContaining({ completed: true })] })
    act(() => result.current.toggleTask('task-1'))
    expect(result.current.state.history[0].status).toBe('missed')
    expect(result.current.state.totalHasanat).toBe(0)
  })
  it('ignores edits to dates without a record', () => {
    seed()
    const { result } = renderHook(() => useMaamulat())
    act(() => result.current.setSelectedDate('2026-01-01'))
    act(() => {
      result.current.toggleTask('task-1')
      result.current.setSleepTime('01:00 AM')
      result.current.adjustTakbeerOola(1)
    })
    expect(result.current.state.history).toEqual([])
    expect(result.current.state.sleepTime).toBe('11:30 PM')
    expect(result.current.state.tasks[0].completed).toBe(false)
  })
  it('preserves completed default tasks when resetting customization', () => {
    seed({ tasks: [task({ id: 'istighfar_morning', completed: true, completedAt: 'stamp' })] })
    const { result } = renderHook(() => useMaamulat())
    act(() => result.current.resetCategoriesAndTasksToDefault())
    expect(result.current.state.tasks.find(t => t.id === 'istighfar_morning'))
      .toMatchObject({ completed: true, completedAt: 'stamp' })
    expect(result.current.state.tasks.length).toBeGreaterThan(1)
  })
  it('re-syncs goalDay when editing a past day breaks or restores a synced streak', () => {
    seed({
      syncGoalWithStreak: true,
      goalDay: 3,
      tasks: [task({ completed: false })],
      history: [
        record({ date: '2026-06-01', tasks: [task({ completed: true })], completedCount: 1, totalCount: 1, status: 'completed' }),
        record({ date: '2026-05-31', tasks: [task({ completed: true })], completedCount: 1, totalCount: 1, status: 'completed' }),
      ],
    })
    const { result } = renderHook(() => useMaamulat())
    act(() => result.current.setSelectedDate('2026-06-01'))
    act(() => result.current.toggleTask('task-1'))
    expect(result.current.state.streak.current).toBe(0)
    expect(result.current.state.goalDay).toBe(1)

    act(() => result.current.toggleTask('task-1'))
    expect(result.current.state.streak.current).toBe(2)
    expect(result.current.state.goalDay).toBe(3)
  })
  it('applies the Ramadan 70x multiplier when viewing and toggling a past Ramadan day', () => {
    seed({
      totalHasanat: 0,
      history: [
        record({ date: '2026-03-05', tasks: [task({ hasanat: 100, completed: false })], completedCount: 0, totalCount: 1, status: 'missed', hasanatEarned: 0 }),
      ],
    })
    const { result } = renderHook(() => useMaamulat())
    expect(result.current.isRamadan).toBe(false)
    act(() => result.current.setSelectedDate('2026-03-05'))
    expect(result.current.isRamadan).toBe(true)
    expect(result.current.hasanatMultiplier).toBe(70)
    act(() => result.current.toggleTask('task-1'))
    expect(result.current.state.history[0].hasanatEarned).toBe(7000)
    expect(result.current.state.totalHasanat).toBe(7000)
  })
  it('handles all-hidden tasks without NaN percentages or false streak qualification', () => {
    seed({ tasks: [task({ hidden: true, completed: true })] })
    const { result } = renderHook(() => useMaamulat())
    expect(result.current.totalTasksCount).toBe(0)
    expect(result.current.completionPercentage).toBe(0)
    expect(result.current.streakDetails.isTodayQualified).toBe(false)
  })
  it('sanitizes unsafe links inside history snapshots and keeps future-dated backups intact on restore', () => {
    seed()
    const { result } = renderHook(() => useMaamulat())
    act(() => result.current.restoreBackup(state({
      todayDate: '2026-06-05',
      tasks: [task({ completed: true })],
      history: [record({
        date: '2026-06-01',
        tasks: [task({ linkUrl: 'javascript:alert(1)' }), task({ id: 'ok', linkUrl: 'https://example.com' })],
      })],
    })))
    expect(result.current.state.todayDate).toBe(today)
    expect(result.current.state.tasks[0].completed).toBe(true)
    expect(result.current.state.history[0].tasks?.[0].linkUrl).toBeUndefined()
    expect(result.current.state.history[0].tasks?.[1].linkUrl).toBe('https://example.com')
  })
})
