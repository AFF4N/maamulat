import type { CategoryConfig, DayRecord, MaamulatState, MaamulatTask } from '../src/types'

export const category = (overrides: Partial<CategoryConfig> = {}): CategoryConfig => ({
  id: 'salah', urdu: 'نماز', english: 'Prayer', emoji: '🕌', ...overrides,
})
export const task = (overrides: Partial<MaamulatTask> = {}): MaamulatTask => ({
  id: 'task-1', category: 'salah', urduTitle: 'نماز', englishTitle: 'Prayer',
  emoji: '🕌', hasanat: 100, completed: false, ...overrides,
})
export const record = (overrides: Partial<DayRecord> = {}): DayRecord => ({
  date: '2026-03-01', urduDate: '01 مارچ 2026', goalDay: 2, goalMaxDays: 40,
  completedCount: 3, totalCount: 5, hasanatEarned: 300, takbeerOola: 2,
  sleepTime: '11:30 PM', wakeTime: '05:00 AM', status: 'completed', ...overrides,
})
export const state = (overrides: Partial<MaamulatState> = {}): MaamulatState => ({
  version: 2, todayDate: '2026-03-02', goalDay: 3, goalMaxDays: 40,
  syncGoalWithStreak: false, hijriAdjustment: 0,
  streak: { current: 1, highest: 2, lastActiveDate: '2026-03-02' },
  totalHasanat: 100, takbeerOola: 2, sleepTime: '11:30 PM', wakeTime: '05:00 AM',
  categories: [category()], tasks: [task()], history: [], ...overrides,
})
