import { ALL_WEEK_DAYS, DAILY_REMINDERS, type DefaultReminder } from '../constants/dailyReminders.js';

export const DEFAULT_SCHEDULE_TIME_PKT = '21:00';
export const SUBSCRIPTIONS_HASH_KEY = 'maamulat_push_subscriptions_v2';
export const LEGACY_SUBSCRIPTIONS_SET_KEY = 'maamulat_push_subscriptions';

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

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

export interface RedisEnv {
  url?: string;
  token?: string;
  isConfigured: boolean;
}

function isValidRedisUrl(value?: string): boolean {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isPlaceholderSecret(value?: string): boolean {
  if (!value) return true;
  const trimmed = value.trim();
  return !trimmed || /^\[.+\]$/.test(trimmed);
}

/**
 * Read Upstash Redis environment variables
 */
export function getRedisEnv(): RedisEnv {
  const env = (typeof globalThis !== 'undefined' && (globalThis as any).process?.env)
    ? (globalThis as any).process.env
    : {};
  const url = env.KV_REST_API_URL?.trim();
  const token = env.KV_REST_API_TOKEN?.trim();
  const isConfigured = isValidRedisUrl(url) && !isPlaceholderSecret(token);
  return {
    url,
    token,
    isConfigured
  };
}

/**
 * Execute an Upstash Redis REST command and throw on configuration, network,
 * HTTP, or Redis-level errors. Use this for critical reads, locks, and writes.
 */
export async function runRedisStrict(command: (string | number)[]): Promise<any> {
  const { url, token, isConfigured } = getRedisEnv();
  if (!isConfigured || !url || !token) {
    throw new Error('Redis is not configured.');
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(command)
    });
  } catch (err: any) {
    throw new Error(`Redis ${command[0]} failed: ${err?.message || 'Network error'}`);
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const reason = data?.error || `HTTP ${res.status}`;
    throw new Error(`Redis ${command[0]} failed: ${reason}`);
  }
  if (data && typeof data === 'object' && 'error' in data && data.error) {
    throw new Error(`Redis ${command[0]} failed: ${data.error}`);
  }

  return data?.result ?? null;
}

/**
 * Execute arbitrary Upstash Redis REST command via POST JSON array
 * (returns null on failure for non-critical audit logs and best-effort cleanup)
 */
export async function runRedis(command: (string | number)[]): Promise<any> {
  const { isConfigured } = getRedisEnv();
  if (!isConfigured) return null;

  try {
    return await runRedisStrict(command);
  } catch (err) {
    console.error('Redis command failed:', command[0], err);
    return null;
  }
}

/**
 * Fetch all push subscriptions from the endpoint-keyed Hash, merging any legacy Set entries.
 * shortcut: reads legacy Set alongside Hash, remove once all pre-v2 subscribers have migrated.
 */
export async function getSubscriptions(): Promise<string[]> {
  const [hashVals, legacySubs] = await Promise.all([
    runRedisStrict(['HVALS', SUBSCRIPTIONS_HASH_KEY]),
    runRedis(['SMEMBERS', LEGACY_SUBSCRIPTIONS_SET_KEY])
  ]);
  const byEndpoint = new Map<string, string>();
  const extras: string[] = [];

  for (const source of [legacySubs, hashVals]) {
    for (const item of Array.isArray(source) ? source : []) {
      try {
        const ep = JSON.parse(item)?.endpoint;
        if (typeof ep === 'string' && ep) {
          byEndpoint.set(ep, item);
          continue;
        }
      } catch {}
      extras.push(item);
    }
  }

  return [...byEndpoint.values(), ...extras];
}

/**
 * Atomically store or replace a push subscription keyed by its endpoint.
 */
export async function saveSubscription(endpoint: string, subStr: string): Promise<void> {
  await runRedisStrict(['HSET', SUBSCRIPTIONS_HASH_KEY, endpoint, subStr]);
}

/**
 * Delete a push subscription by endpoint from the Hash (plus best-effort legacy Set cleanup).
 */
export async function deleteSubscriptionByEndpoint(endpoint: string): Promise<void> {
  await runRedisStrict(['HDEL', SUBSCRIPTIONS_HASH_KEY, endpoint]);
  const legacySubs = await runRedis(['SMEMBERS', LEGACY_SUBSCRIPTIONS_SET_KEY]);
  if (Array.isArray(legacySubs) && legacySubs.length > 0) {
    const toRemove = legacySubs.filter((item: string) => {
      try {
        return JSON.parse(item)?.endpoint === endpoint;
      } catch {
        return false;
      }
    });
    if (toRemove.length > 0) {
      await runRedis(['SREM', LEGACY_SUBSCRIPTIONS_SET_KEY, ...toRemove]);
    }
  }
}

/**
 * Remove an expired or invalid subscription from Redis
 */
export async function removeSubscription(subStr: string): Promise<boolean> {
  let endpoint: string | undefined;
  try {
    const parsed = JSON.parse(subStr);
    if (typeof parsed?.endpoint === 'string' && parsed.endpoint) {
      endpoint = parsed.endpoint;
    }
  } catch {}

  const ops: Promise<any>[] = [runRedis(['SREM', LEGACY_SUBSCRIPTIONS_SET_KEY, subStr])];
  if (endpoint) {
    ops.unshift(runRedis(['HDEL', SUBSCRIPTIONS_HASH_KEY, endpoint]));
  }
  const results = await Promise.all(ops);
  return results.some(Boolean);
}

/**
 * Load cloud reminders from Redis, auto-seeding with DAILY_REMINDERS if empty.
 * Throws on Redis errors so callers never treat an outage as an empty list.
 */
export async function getStoredReminders(): Promise<DefaultReminder[]> {
  const raw = await runRedisStrict(['GET', 'maamulat_custom_reminders']);
  let list: any[] = [];
  if (raw) {
    try {
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (Array.isArray(parsed) && parsed.length > 0) {
        list = parsed;
      }
    } catch {}
  }

  // Auto-seed into Redis only if key is genuinely missing or invalid
  if (list.length === 0) {
    list = DAILY_REMINDERS;
    await runRedisStrict(['SET', 'maamulat_custom_reminders', JSON.stringify(list)]);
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

  const result = await runRedisStrict([
    'SET',
    'maamulat_custom_reminders',
    JSON.stringify(normalized)
  ]);
  if (result !== 'OK') {
    throw new Error('Redis failed to persist reminders.');
  }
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

  return mutateStoredReminders((list) => {
    let matched = false;
    const updated = list.map((item, i) => {
      const isMatch = targetId ? item.id === targetId : i === targetIdx;
      if (!isMatch) return item;
      matched = true;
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
    });
    if (!matched) {
      throw new HttpError(404, 'Reminder not found.');
    }
    return updated;
  });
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
      throw new HttpError(400, 'You must keep at least one reminder in the cloud database.');
    }
    const isId = typeof idOrIndex === 'string';
    const next = list.filter((item, i) => (isId ? item.id !== idOrIndex : i !== idOrIndex));
    if (next.length === list.length) {
      throw new HttpError(404, 'Reminder not found.');
    }
    return next;
  });
}

