import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getRedisEnv, runRedisStrict } from '../src/utils/redisUtils.js';
import { normalizeTimeZone } from '../src/utils/timezoneUtils.js';

const SUBSCRIPTIONS_KEY = 'maamulat_push_subscriptions';
const MAX_ENDPOINT_LENGTH = 2048;

function isValidHttpsUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_ENDPOINT_LENGTH) {
    return false;
  }
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

async function removeMatchingEndpoint(endpoint: string, keepRecord?: string): Promise<void> {
  const result = await runRedisStrict(['SMEMBERS', SUBSCRIPTIONS_KEY]);
  const allSubs: string[] = Array.isArray(result) ? result : [];

  for (const item of allSubs) {
    if (keepRecord && item === keepRecord) continue;
    let parsedEndpoint: string | undefined;
    try {
      parsedEndpoint = JSON.parse(item)?.endpoint;
    } catch {
      continue;
    }
    if (parsedEndpoint === endpoint) {
      await runRedisStrict(['SREM', SUBSCRIPTIONS_KEY, item]);
    }
  }
}

/**
 * Serverless function to manage Web Push subscriptions
 * Stored in Upstash Redis REST API (Free 10,000 commands/day)
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader?.('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed. Use POST.' });
  }

  const { action, subscription, endpoint, timezone } = req.body || {};
  const isUnsubscribe =
    action === 'unsubscribe' && typeof endpoint === 'string' && endpoint.length > 0 && endpoint.length <= MAX_ENDPOINT_LENGTH;
  const isSubscribe = action === 'subscribe' && isValidHttpsUrl(subscription?.endpoint);

  if (!isUnsubscribe && !isSubscribe) {
    return res.status(400).json({ success: false, error: 'Invalid request payload.' });
  }

  const { isConfigured } = getRedisEnv();
  if (!isConfigured) {
    return res.status(200).json({
      success: true,
      notice: 'Subscription acknowledged. To persist across all cron runs, connect Upstash Redis in your Vercel project settings.'
    });
  }

  try {
    if (isUnsubscribe) {
      await removeMatchingEndpoint(endpoint);
      return res.status(200).json({ success: true, message: 'Unsubscribed successfully.' });
    }

    const resolvedTimezone = normalizeTimeZone(timezone || subscription.timezone);
    const subRecord: Record<string, unknown> = {
      endpoint: subscription.endpoint,
      timezone: resolvedTimezone
    };
    if (subscription.expirationTime !== undefined) {
      subRecord.expirationTime = subscription.expirationTime;
    }
    if (subscription.keys && typeof subscription.keys === 'object') {
      const keys: Record<string, string> = {};
      if (typeof subscription.keys.p256dh === 'string') keys.p256dh = subscription.keys.p256dh;
      if (typeof subscription.keys.auth === 'string') keys.auth = subscription.keys.auth;
      subRecord.keys = keys;
    }

    const newSubString = JSON.stringify(subRecord);
    // Add the fresh record before pruning stale entries so a mid-flight failure never drops a subscriber
    await runRedisStrict(['SADD', SUBSCRIPTIONS_KEY, newSubString]);
    await removeMatchingEndpoint(subscription.endpoint, newSubString);

    return res.status(200).json({
      success: true,
      timezone: resolvedTimezone,
      message: 'Subscribed successfully.'
    });
  } catch (error) {
    console.error('Error handling subscription:', error);
    return res.status(500).json({ success: false, error: 'Failed to update subscription.' });
  }
}
