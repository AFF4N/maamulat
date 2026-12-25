import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  getRedisEnv,
  saveSubscription,
  deleteSubscriptionByEndpoint
} from '../src/utils/redisUtils.js';
import { normalizeTimeZone } from '../src/utils/timezoneUtils.js';

const MAX_ENDPOINT_LENGTH = 2048;
const MAX_KEY_LENGTH = 256;
const BASE64URL_RE = /^[A-Za-z0-9\-_=]+$/;
const IPV4_RE = /^\d{1,3}(\.\d{1,3}){3}$/;

function isValidPushEndpoint(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_ENDPOINT_LENGTH) {
    return false;
  }
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' || parsed.port !== '') return false;
    const host = parsed.hostname.toLowerCase();
    // Block loopback, IP literals, single-label and local/internal hosts to prevent SSRF
    if (
      !host.includes('.') ||
      host.includes(':') ||
      IPV4_RE.test(host) ||
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function isValidPushKey(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MAX_KEY_LENGTH &&
    BASE64URL_RE.test(value)
  );
}

function isValidExpirationTime(value: unknown): value is number | null | undefined {
  return (
    value === undefined ||
    value === null ||
    (typeof value === 'number' && Number.isFinite(value) && value >= 0)
  );
}

/**
 * Serverless function to manage Web Push subscriptions
 * Stored in an endpoint-keyed Upstash Redis Hash (O(1) per request)
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader?.('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed. Use POST.' });
  }

  const { action, subscription, endpoint, timezone } = req.body || {};
  const isUnsubscribe =
    action === 'unsubscribe' &&
    typeof endpoint === 'string' &&
    endpoint.length > 0 &&
    endpoint.length <= MAX_ENDPOINT_LENGTH;
  const isSubscribe =
    action === 'subscribe' &&
    isValidPushEndpoint(subscription?.endpoint) &&
    Boolean(subscription?.keys && typeof subscription.keys === 'object') &&
    isValidPushKey(subscription?.keys?.p256dh) &&
    isValidPushKey(subscription?.keys?.auth) &&
    isValidExpirationTime(subscription?.expirationTime);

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
      await deleteSubscriptionByEndpoint(endpoint);
      return res.status(200).json({ success: true, message: 'Unsubscribed successfully.' });
    }

    const resolvedTimezone = normalizeTimeZone(timezone || subscription.timezone);
    const subRecord: Record<string, unknown> = {
      endpoint: subscription.endpoint,
      timezone: resolvedTimezone,
      keys: {
        p256dh: subscription.keys.p256dh,
        auth: subscription.keys.auth
      }
    };
    if (subscription.expirationTime !== undefined) {
      subRecord.expirationTime = subscription.expirationTime;
    }

    await saveSubscription(subscription.endpoint, JSON.stringify(subRecord));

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
