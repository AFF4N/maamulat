export const DEFAULT_TIMEZONE = 'Asia/Karachi';

export interface LocalClock {
  timeZone: string;
  dateLocal: string;
  timeLocal: string;
  dayOfWeek: number;
  minutesOfDay: number;
}

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6
};

/**
 * Validates an IANA timezone name (e.g. "Asia/Karachi", "Asia/Kuala_Lumpur").
 */
export function isValidTimeZone(tz?: unknown): tz is string {
  if (typeof tz !== 'string' || !tz.trim()) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz.trim() }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

/**
 * Returns a validated IANA timezone string or the fallback timezone.
 */
export function normalizeTimeZone(tz?: unknown, fallback = DEFAULT_TIMEZONE): string {
  if (isValidTimeZone(tz)) {
    return tz.trim();
  }
  return fallback;
}

/**
 * Detects the current browser's IANA timezone safely.
 */
export function getBrowserTimeZone(): string {
  try {
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return normalizeTimeZone(detected);
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

/**
 * Computes the local wall-clock date, time, weekday (0=Sun..6=Sat), and
 * minutes-of-day for any IANA timezone (automatically handling DST & half-hour offsets).
 */
export function getLocalClock(timeZone: string, now: Date = new Date()): LocalClock {
  const safeTz = normalizeTimeZone(timeZone);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(now);

  const map: Record<string, string> = {};
  for (const part of parts) {
    map[part.type] = part.value;
  }

  const rawHour = Number(map.hour ?? '0');
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(map.minute ?? '0');
  const dayOfWeek = WEEKDAY_MAP[map.weekday] ?? 0;

  return {
    timeZone: safeTz,
    dateLocal: `${map.year}-${map.month}-${map.day}`,
    timeLocal: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    dayOfWeek,
    minutesOfDay: hour * 60 + minute
  };
}
