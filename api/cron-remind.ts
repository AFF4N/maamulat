import { timingSafeEqual } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { addDays } from '../src/utils/dateUtils.js';
import {
  getRedisEnv,
  runRedis,
  runRedisStrict,
  getSubscriptions,
  getStoredReminders,
  normalizeScheduleDays,
  normalizeScheduleTimePkt
} from '../src/utils/redisUtils.js';
import { initVapid, dispatchWebPush } from '../src/utils/pushUtils.js';
import {
  DEFAULT_TIMEZONE,
  getLocalClock,
  normalizeTimeZone,
  type LocalClock
} from '../src/utils/timezoneUtils.js';
import type { DefaultReminder } from '../src/constants/dailyReminders.js';

const DAILY_LOCK_TTL_SECONDS = 86400;
const DEFAULT_SCHEDULE_WINDOW_MINUTES = 5;

export interface PktClock {
  datePkt: string;
  timePkt: string;
  dayOfWeek: number;
  minutesOfDay: number;
}

export function getPktClock(now: Date = new Date()): PktClock {
  const clock = getLocalClock(DEFAULT_TIMEZONE, now);
  return {
    datePkt: clock.dateLocal,
    timePkt: clock.timeLocal,
    dayOfWeek: clock.dayOfWeek,
    minutesOfDay: clock.minutesOfDay
  };
}

export function getPktDateKey(now: Date = new Date()): string {
  return getLocalClock(DEFAULT_TIMEZONE, now).dateLocal;
}

function secretsMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function getDueReminderDateOffset(
  reminder: DefaultReminder,
  clock: Pick<LocalClock, 'dayOfWeek' | 'minutesOfDay'>,
  windowMinutes: number = DEFAULT_SCHEDULE_WINDOW_MINUTES
): 0 | -1 | null {
  if (!reminder.scheduleEnabled) return null;
  const days = normalizeScheduleDays(reminder.scheduleDays);
  const scheduleTime = normalizeScheduleTimePkt(reminder.scheduleTimePkt);
  const [h, m] = scheduleTime.split(':').map(Number);
  const scheduledMinutes = h * 60 + m;

  const diff = clock.minutesOfDay - scheduledMinutes;
  if (diff >= 0 && diff < windowMinutes && days.includes(clock.dayOfWeek)) {
    return 0;
  }

  // Handle reminders scheduled within windowMinutes of midnight (e.g. 23:58 checked at 00:01)
  const wrappedDiff = clock.minutesOfDay + 1440 - scheduledMinutes;
  const yesterdayDow = (clock.dayOfWeek + 6) % 7;
  if (wrappedDiff >= 0 && wrappedDiff < windowMinutes && days.includes(yesterdayDow)) {
    return -1;
  }

  return null;
}

export function isReminderDue(
  reminder: DefaultReminder,
  clock: Pick<LocalClock, 'dayOfWeek' | 'minutesOfDay'>,
  windowMinutes: number = DEFAULT_SCHEDULE_WINDOW_MINUTES
): boolean {
  return getDueReminderDateOffset(reminder, clock, windowMinutes) !== null;
}

export function groupSubscriptionsByTimezone(rawSubs: string[]): Map<string, string[]> {
  const grouped = new Map<string, string[]>();
  for (const subStr of rawSubs) {
    let timeZone = DEFAULT_TIMEZONE;
    try {
      const parsed = JSON.parse(subStr);
      timeZone = normalizeTimeZone(parsed?.timezone, DEFAULT_TIMEZONE);
    } catch {
      timeZone = DEFAULT_TIMEZONE;
    }
    const bucket = grouped.get(timeZone);
    if (bucket) {
      bucket.push(subStr);
    } else {
      grouped.set(timeZone, [subStr]);
    }
  }
  return grouped;
}

function getQueryParam(query: VercelRequest['query'], key: string): string | undefined {
  const val = query?.[key];
  if (Array.isArray(val)) return val[0];
  return typeof val === 'string' ? val : undefined;
}

function parseWindowMinutes(raw?: string): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return DEFAULT_SCHEDULE_WINDOW_MINUTES;
  return Math.max(1, Math.min(15, Math.floor(parsed)));
}

async function dispatchSingleReminderWithLock(params: {
  reminder: DefaultReminder;
  rawSubs: string[];
  lockKey: string;
  dateLocal: string;
  timeZone: string;
  force: boolean;
}) {
  const { reminder, rawSubs, lockKey, dateLocal, timeZone, force } = params;
  let lockAcquired = false;

  if (!force) {
    const lockResult = await runRedisStrict([
      'SET',
      lockKey,
      new Date().toISOString(),
      'EX',
      DAILY_LOCK_TTL_SECONDS,
      'NX'
    ]);
    if (lockResult !== 'OK') {
      return {
        skipped: true as const,
        sentCount: 0,
        prunedCount: 0,
        failedCount: 0
      };
    }
    lockAcquired = true;
  }

  try {
    const { sentCount, prunedCount, failedCount } = await dispatchWebPush(rawSubs, reminder);

    if (lockAcquired && sentCount === 0 && failedCount > 0) {
      await runRedis(['DEL', lockKey]);
    }

    const logData = {
      timestamp: new Date().toISOString(),
      dateLocal,
      timeZone,
      reminder,
      sentCount,
      prunedCount,
      failedCount
    };
    await runRedis(['SET', 'maamulat_last_cron_log', JSON.stringify(logData)]);

    return {
      skipped: false as const,
      sentCount,
      prunedCount,
      failedCount
    };
  } catch (error) {
    if (lockAcquired) {
      await runRedis(['DEL', lockKey]);
    }
    throw error;
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader?.('Cache-Control', 'no-store');

  if (req.method && req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed. Use GET or POST.' });
  }

  // 1. Security: fail closed if CRON_SECRET is missing, verify Bearer token in constant time
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret) {
    return res.status(500).json({
      success: false,
      error: 'Security Error: CRON_SECRET is not configured. Please set CRON_SECRET in Vercel environment variables.'
    });
  }
  const authHeader = typeof req.headers['authorization'] === 'string' ? req.headers['authorization'] : '';
  if (!secretsMatch(authHeader, `Bearer ${cronSecret}`)) {
    return res.status(401).json({ success: false, error: 'Unauthorized cron trigger' });
  }

  // 2. Verify VAPID server configuration
  const vapid = initVapid();
  if (!vapid.configured) {
    return res.status(500).json({ success: false, error: vapid.error });
  }

  const { isConfigured: redisConfigured } = getRedisEnv();
  if (!redisConfigured) {
    return res.status(500).json({
      success: false,
      error: 'Missing Redis configuration. Set KV_REST_API_URL and KV_REST_API_TOKEN in Vercel.'
    });
  }

  const forceParam = getQueryParam(req.query, 'force');
  const force = forceParam === 'true' || forceParam === '1';
  const mode = getQueryParam(req.query, 'mode')?.toLowerCase();
  const targetId = getQueryParam(req.query, 'id')?.trim();
  const windowMinutes = parseWindowMinutes(getQueryParam(req.query, 'window'));
  const now = new Date();
  const defaultClock = getLocalClock(DEFAULT_TIMEZONE, now);

  try {
    // ------------------------------------------------------------------
    // MODE: schedule — Per-user local-timezone multi-notification heartbeat
    // Groups subscribers by IANA timezone and sends reminders due in each
    // subscriber's own local time (e.g. 9:00 PM in PK AND 9:00 PM in KL).
    // ------------------------------------------------------------------
    if (mode === 'schedule') {
      const activeReminders = await getStoredReminders();
      const enabledReminders = activeReminders.filter((r) => r.scheduleEnabled);

      if (enabledReminders.length === 0) {
        return res.status(200).json({
          success: true,
          mode: 'schedule',
          checkedTimezones: 0,
          dueCount: 0,
          sentCount: 0,
          message: 'No scheduled reminders enabled.'
        });
      }

      const rawSubs = await getSubscriptions();
      if (!rawSubs || rawSubs.length === 0) {
        return res.status(200).json({
          success: true,
          mode: 'schedule',
          checkedTimezones: 0,
          dueCount: 0,
          sentCount: 0,
          message: 'No active push subscriptions found.'
        });
      }

      const subsByTimezone = groupSubscriptionsByTimezone(rawSubs);
      let dueCount = 0;
      let dispatchedCount = 0;
      let totalSent = 0;
      let totalPruned = 0;
      let totalFailed = 0;

      const results: Array<{
        id: string;
        title: string;
        timeZone: string;
        dateLocal: string;
        scheduleTime: string;
        skipped: boolean;
        sentCount: number;
        prunedCount: number;
        failedCount: number;
      }> = [];

      for (const [timeZone, tzSubs] of subsByTimezone.entries()) {
        const clock = getLocalClock(timeZone, now);

        for (const reminder of enabledReminders) {
          const offset = getDueReminderDateOffset(reminder, clock, windowMinutes);
          if (offset === null) continue;

          dueCount++;
          const slotDate = offset === -1 ? addDays(clock.dateLocal, -1) : clock.dateLocal;
          const slotTime = normalizeScheduleTimePkt(reminder.scheduleTimePkt);
          const lockKey = `maamulat_cron_sent_${slotDate}_${reminder.id}_${slotTime}_${timeZone}`;
          const outcome = await dispatchSingleReminderWithLock({
            reminder,
            rawSubs: tzSubs,
            lockKey,
            dateLocal: slotDate,
            timeZone,
            force
          });

          if (!outcome.skipped) {
            dispatchedCount++;
            totalSent += outcome.sentCount;
            totalPruned += outcome.prunedCount;
            totalFailed += outcome.failedCount;
          }

          results.push({
            id: reminder.id,
            title: reminder.title,
            timeZone,
            dateLocal: slotDate,
            scheduleTime: slotTime,
            ...outcome
          });
        }
      }

      return res.status(200).json({
        success: true,
        mode: 'schedule',
        checkedTimezones: subsByTimezone.size,
        dueCount,
        dispatchedCount,
        skipped: dueCount > 0 && dispatchedCount === 0,
        sentCount: totalSent,
        prunedCount: totalPruned,
        failedCount: totalFailed,
        results
      });
    }

    // ------------------------------------------------------------------
    // DIRECT / ROTATE / DEFAULT MODES
    // ------------------------------------------------------------------
    const rawSubs = await getSubscriptions();
    if (!rawSubs || rawSubs.length === 0) {
      return res.status(200).json({
        success: true,
        sentCount: 0,
        message: 'No active push subscriptions found.'
      });
    }

    const activeReminders = await getStoredReminders();
    if (activeReminders.length === 0) {
      return res.status(500).json({ success: false, error: 'No reminders configured.' });
    }
    let reminder: DefaultReminder | undefined;
    let lockSuffix: string;

    if (targetId) {
      reminder = activeReminders.find((r) => r.id === targetId);
      if (!reminder) {
        return res.status(404).json({ success: false, error: `Reminder "${targetId}" not found.` });
      }
      lockSuffix = reminder.id;
    } else if (mode === 'rotate') {
      const dayNumber = Math.floor(Date.parse(`${defaultClock.dateLocal}T00:00:00Z`) / 86400000);
      reminder = activeReminders[((dayNumber % activeReminders.length) + activeReminders.length) % activeReminders.length];
      lockSuffix = 'rotate';
    } else {
      reminder = activeReminders.find((r) => r.isDefault) || activeReminders[0];
      lockSuffix = reminder.id;
    }

    const lockKey = `maamulat_cron_sent_${defaultClock.dateLocal}_${lockSuffix}`;
    const outcome = await dispatchSingleReminderWithLock({
      reminder,
      rawSubs,
      lockKey,
      dateLocal: defaultClock.dateLocal,
      timeZone: DEFAULT_TIMEZONE,
      force
    });

    if (outcome.skipped) {
      return res.status(200).json({
        success: true,
        skipped: true,
        datePkt: defaultClock.dateLocal,
        reminderId: reminder.id,
        sentCount: 0,
        message: `Reminder "${reminder.id}" already sent for ${defaultClock.dateLocal}.`
      });
    }

    return res.status(200).json({
      success: true,
      datePkt: defaultClock.dateLocal,
      reminderId: reminder.id,
      sentCount: outcome.sentCount,
      prunedCount: outcome.prunedCount,
      failedCount: outcome.failedCount,
      reminder
    });
  } catch (error: any) {
    console.error('Error executing cron push:', error);
    return res.status(500).json({ success: false, error: error?.message || 'Internal server error' });
  }
}
