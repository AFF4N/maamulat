import { ALL_WEEK_DAYS, DAILY_REMINDERS, type DefaultReminder } from '../constants/dailyReminders.js';

export const DEFAULT_SCHEDULE_TIME_PKT = '21:00';

export function normalizeScheduleTimePkt(time?: unknown, fallback = DEFAULT_SCHEDULE_TIME_PKT): string {
  if (typeof time !== 'string') return fallback;
  const match = time.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return fallback;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return fallback;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

export function normalizeScheduleDays(days?: unknown): number[] {
  if (!Array.isArray(days)) return [...ALL_WEEK_DAYS];
  const valid = Array.from(
    new Set(
      days
        .map((d) => Number(d))
        .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
    )
  ).sort((a, b) => a - b);
  return valid.length > 0 ? valid : [...ALL_WEEK_DAYS];
}

function normalizeReminderItem(r: any, index: number, hasDefault: boolean): DefaultReminder {
  const isDefault = hasDefault ? Boolean(r.isDefault) : index === 0;
  return {
    id: r.id || `rem_${index + 1}`,
    title: r.title,
    body: r.body,
    url: r.url || '/?action=missing-reports',
    isDefault,
    scheduleEnabled: r.scheduleEnabled !== undefined ? Boolean(r.scheduleEnabled) : isDefault,
    scheduleTimePkt: normalizeScheduleTimePkt(r.scheduleTimePkt),
    scheduleDays: normalizeScheduleDays(r.scheduleDays)
  };
}

export interface RedisEnv {
  url?: string;
  token?: string;
  isConfigured: boolean;
}

/**
 * Read Upstash Redis environment variables
 */
export function getRedisEnv(): RedisEnv {
  const env = (typeof globalThis !== 'undefined' && (globalThis as any).process?.env)
    ? (globalThis as any).process.env
    : {};
  const url = env.KV_REST_API_URL;
  const token = env.KV_REST_API_TOKEN;
  return {
    url,
    token,
    isConfigured: Boolean(url && token)
  };
}

/**
 * Execute arbitrary Upstash Redis REST command via POST JSON array
 */
export async function runRedis(command: (string | number)[]): Promise<any> {
  const { url, token, isConfigured } = getRedisEnv();
  if (!isConfigured || !url || !token) return null;

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(command)
    });
    const data = await res.json();
    return data.result;
  } catch (err) {
    console.error('Redis command failed:', command[0], err);
    return null;
  }
}

/**
 * Fetch all push subscriptions from Upstash Set
 */
export async function getSubscriptions(): Promise<string[]> {
  const result = await runRedis(['SMEMBERS', 'maamulat_push_subscriptions']);
  return Array.isArray(result) ? result : [];
}

/**
 * Remove an expired or invalid subscription from Upstash Set
 */
export async function removeSubscription(subStr: string): Promise<boolean> {
  const result = await runRedis(['SREM', 'maamulat_push_subscriptions', subStr]);
  return Boolean(result);
}

/**
 * Load cloud reminders from Redis, auto-seeding with DAILY_REMINDERS if empty
 */
export async function getStoredReminders(): Promise<DefaultReminder[]> {
  const raw = await runRedis(['GET', 'maamulat_custom_reminders']);
  let list: any[] = [];
  if (raw) {
    try {
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (Array.isArray(parsed) && parsed.length > 0) {
        list = parsed;
      }
    } catch {}
  }

  // Auto-seed into Redis if not yet stored
  if (list.length === 0) {
    list = DAILY_REMINDERS;
    await runRedis(['SET', 'maamulat_custom_reminders', JSON.stringify(list)]);
  }

  const hasDefault = list.some((r: any) => r.isDefault);
  return list.map((r: any, i: number) => normalizeReminderItem(r, i, hasDefault));
}

/**
 * Replace all reminders in Redis
 */
export async function saveStoredReminders(reminders: DefaultReminder[]): Promise<DefaultReminder[]> {
  const hasDefault = reminders.some((r) => r.isDefault);
  const normalized = reminders.map((r, i) => normalizeReminderItem(r, i, hasDefault));

  await runRedis(['SET', 'maamulat_custom_reminders', JSON.stringify(normalized)]);
  return normalized;
}

/**
 * Generic helper to mutate stored reminders in-place and persist to Redis
 */
export async function mutateStoredReminders(
  mutator: (list: DefaultReminder[]) => DefaultReminder[]
): Promise<DefaultReminder[]> {
  const current = await getStoredReminders();
  const modified = mutator(current);
  return saveStoredReminders(modified);
}

/**
 * Update a specific reminder in Redis
 */
export async function updateStoredReminder(
  updateData: Partial<DefaultReminder> & { id?: string },
  index?: number
): Promise<DefaultReminder[]> {
  const targetId = updateData.id;
  const targetIdx = index !== undefined ? Number(index) : -1;

  return mutateStoredReminders((list) =>
    list.map((item, i) => {
      const match = targetId ? item.id === targetId : i === targetIdx;
      if (!match) return item;
      return {
        ...item,
        title: updateData.title !== undefined ? String(updateData.title).trim() : item.title,
        body: updateData.body !== undefined ? String(updateData.body).trim() : item.body,
        url: updateData.url !== undefined ? String(updateData.url).trim() : item.url,
        isDefault: updateData.isDefault !== undefined ? Boolean(updateData.isDefault) : item.isDefault,
        scheduleEnabled:
          updateData.scheduleEnabled !== undefined
            ? Boolean(updateData.scheduleEnabled)
            : item.scheduleEnabled,
        scheduleTimePkt:
          updateData.scheduleTimePkt !== undefined
            ? normalizeScheduleTimePkt(updateData.scheduleTimePkt, item.scheduleTimePkt)
            : item.scheduleTimePkt,
        scheduleDays:
          updateData.scheduleDays !== undefined
            ? normalizeScheduleDays(updateData.scheduleDays)
            : item.scheduleDays
      };
    })
  );
}

/**
 * Set a specific reminder as the default in Redis
 */
export async function setDefaultReminder(idOrIndex: string | number): Promise<DefaultReminder[]> {
  const isId = typeof idOrIndex === 'string';
  return mutateStoredReminders((list) =>
    list.map((item, i) => ({
      ...item,
      isDefault: isId ? item.id === idOrIndex : i === idOrIndex
    }))
  );
}

/**
 * Add a new reminder to Redis
 */
export async function addStoredReminder(reminder: {
  title: string;
  body: string;
  url?: string;
  scheduleEnabled?: boolean;
  scheduleTimePkt?: string;
  scheduleDays?: number[];
}): Promise<DefaultReminder[]> {
  return mutateStoredReminders((list) => [
    ...list,
    {
      id: `rem_${Date.now()}`,
      title: reminder.title.trim(),
      body: reminder.body.trim(),
      url: reminder.url?.trim() || '/?action=missing-reports',
      isDefault: list.length === 0,
      scheduleEnabled:
        reminder.scheduleEnabled !== undefined ? Boolean(reminder.scheduleEnabled) : false,
      scheduleTimePkt: normalizeScheduleTimePkt(reminder.scheduleTimePkt),
      scheduleDays: normalizeScheduleDays(reminder.scheduleDays)
    }
  ]);
}

/**
 * Delete a reminder from Redis
 */
export async function deleteStoredReminder(idOrIndex: string | number): Promise<DefaultReminder[]> {
  return mutateStoredReminders((list) => {
    if (list.length <= 1) {
      throw new Error('You must keep at least one reminder in the cloud database.');
    }
    const isId = typeof idOrIndex === 'string';
    return list.filter((item, i) => (isId ? item.id !== idOrIndex : i !== idOrIndex));
  });
}

/**
 * Reset all reminders back to DAILY_REMINDERS in Redis
 */
export async function resetStoredReminders(): Promise<DefaultReminder[]> {
  return saveStoredReminders(DAILY_REMINDERS);
}

