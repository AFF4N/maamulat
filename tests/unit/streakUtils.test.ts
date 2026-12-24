import { describe, expect, it } from 'vitest'
import { calculateStreakDetails, getStreakPassTarget, isCompletionQualified, isDayQualified } from '../../src/utils/streakUtils'
import { record, task } from '../fixtures'

describe('streak qualification', () => {
  it.each([[0, 0], [1, 1], [2, 2], [5, 3], [6, 4], [10, 6]])('rounds target for %i tasks', (total, target) => {
    expect(getStreakPassTarget(total)).toBe(target)
  })
  it('requires a nonempty day unless explicitly marked completed', () => {
    expect(isCompletionQualified(0, 0)).toBe(false)
    expect(isCompletionQualified(2, 5)).toBe(false)
    expect(isCompletionQualified(3, 5)).toBe(true)
    expect(isDayQualified({ completedCount: 0, totalCount: 0, status: 'completed' })).toBe(true)
    expect(isDayQualified({ completedCount: 3, totalCount: 5, status: 'partial' })).toBe(true)
  })
  it('excludes hidden tasks and counts consecutive days ending yesterday', () => {
    const tasks = [task({ completed: true }), task({ id: '2', completed: true }), task({ id: '3', hidden: true })]
    const history = [record({ date: '2026-03-01' }), record({ date: '2026-02-28' }),
      record({ date: '2026-02-26' }), record({ date: '2026-02-25' }), record({ date: '2026-02-24' })]
    expect(calculateStreakDetails(history, tasks, '2026-03-02')).toEqual({
      currentStreak: 3, highestStreak: 3, isTodayQualified: true, consecutivePastDays: 2,
      todayCompletedCount: 2, todayTotalCount: 2, passTargetCount: 2, neededForToday: 0,
    })
  })
  it('stops at failed days and preserves a stored high score', () => {
    const history = [record({ date: '2026-03-01', status: 'missed', completedCount: 0 }),
      record({ date: '2026-02-28' })]
    const result = calculateStreakDetails(history, [task()], '2026-03-02', 12)
    expect(result.currentStreak).toBe(0)
    expect(result.highestStreak).toBe(12)
    expect(result.neededForToday).toBe(1)
  })
  it('handles empty tasks, duplicate dates and unsorted records', () => {
    const result = calculateStreakDetails([record({ date: '2026-02-28' }), record({ date: '2026-03-01' }),
      record({ date: '2026-03-01' })], [], '2026-03-02')
    expect(result.currentStreak).toBe(2)
    expect(result.isTodayQualified).toBe(false)
    expect(result.highestStreak).toBe(2)
  })
})
