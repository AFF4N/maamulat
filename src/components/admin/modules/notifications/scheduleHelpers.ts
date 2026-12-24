export const WEEKDAY_OPTIONS = [
  { value: 0, short: 'Sun' },
  { value: 1, short: 'Mon' },
  { value: 2, short: 'Tue' },
  { value: 3, short: 'Wed' },
  { value: 4, short: 'Thu' },
  { value: 5, short: 'Fri' },
  { value: 6, short: 'Sat' }
] as const;

export const ALL_DAYS: number[] = [0, 1, 2, 3, 4, 5, 6];

export function formatTimePkt12h(time24?: string): string {
  const safe = time24 && /^\d{1,2}:\d{2}$/.test(time24) ? time24 : '21:00';
  const [hStr, mStr] = safe.split(':');
  const h = Number(hStr);
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mStr} ${period}`;
}

export function formatScheduleDays(days?: number[]): string {
  if (!days || days.length === 0 || days.length === 7) return 'Every day';
  const sorted = [...days].sort((a, b) => a - b);
  return sorted
    .map((d) => WEEKDAY_OPTIONS.find((opt) => opt.value === d)?.short)
    .filter(Boolean)
    .join(', ');
}

export function toggleScheduleDay(currentDays: number[], day: number): number[] {
  const base = currentDays.length > 0 ? currentDays : [...ALL_DAYS];
  if (base.includes(day)) {
    if (base.length <= 1) return base;
    return base.filter((d) => d !== day);
  }
  return [...base, day].sort((a, b) => a - b);
}
