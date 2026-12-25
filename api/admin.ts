import { timingSafeEqual } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  HttpError,
  getRedisEnv,
  runRedis,
  getSubscriptions,
  getStoredReminders,
  updateStoredReminder,
  addStoredReminder,
  deleteStoredReminder
} from '../src/utils/redisUtils.js';
import { initVapid, dispatchWebPush } from '../src/utils/pushUtils.js';
import { DEFAULT_TIMEZONE, normalizeTimeZone } from '../src/utils/timezoneUtils.js';



function pinsMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided.trim());
  const b = Buffer.from(expected.trim());
  return a.length === b.length && timingSafeEqual(a, b);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader?.('Cache-Control', 'no-store');

  // CORS & Methods
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed. Use GET or POST.' });
  }

  // 1. PIN Security Validation
  const expectedPin = process.env.ADMIN_PIN;
  if (!expectedPin) {
    return res.status(500).json({
      success: false,
      error: 'Security Error: ADMIN_PIN is not configured. Please set ADMIN_PIN in your Vercel Project Settings to enable admin access.'
    });
  }

  const providedPin = req.headers['x-admin-pin'] as string | undefined;

  if (!providedPin || !pinsMatch(String(providedPin), String(expectedPin))) {
    return res.status(401).json({
      success: false,
      error: 'Unauthorized. Invalid Admin PIN.'
    });
  }

  const { isConfigured: redisConfigured } = getRedisEnv();
  const vapidPublicKey = process.env.VAPID_PUBLIC_KEY || process.env.VITE_VAPID_PUBLIC_KEY;
  const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY;

  const envStatus = {
    redisConfigured,
    vapidConfigured: Boolean(vapidPublicKey && vapidPrivateKey),
    cronSecretConfigured: Boolean(process.env.CRON_SECRET),
    customPinSet: Boolean(process.env.ADMIN_PIN)
  };

  // ----------------------------------------------------------------------
  // GET: Return diagnostic stats, subscriber count, logs, and reminder list
  // ----------------------------------------------------------------------
  if (req.method === 'GET') {
    let subscriberCount = 0;
    let subscribersSample: Array<{ endpoint: string; domain: string; platform: string; timezone?: string }> = [];
    let lastCronLog = null;
    let lastBroadcastLog = null;
    let remindersList: any[] = [];

    if (envStatus.redisConfigured) {
      try {
        const [rawSubs, cronLogStr, bcastLogStr, storedReminders] = await Promise.all([
          getSubscriptions(),
          runRedis(['GET', 'maamulat_last_cron_log']),
          runRedis(['GET', 'maamulat_last_broadcast_log']),
          getStoredReminders()
        ]);

        remindersList = storedReminders;
        subscriberCount = rawSubs.length;

        subscribersSample = rawSubs.slice(0, 50).map((subStr: string) => {
          try {
            const parsed = JSON.parse(subStr);
            const url = new URL(parsed.endpoint);
            let platform = 'Web Push Gateway';
            if (url.hostname.includes('fcm.googleapis.com')) platform = 'Google Chrome / Android';
            else if (url.hostname.includes('push.apple.com')) platform = 'Apple Safari / iOS';
            else if (url.hostname.includes('mozilla.com')) platform = 'Mozilla Firefox';
            else if (url.hostname.includes('windows.com') || url.hostname.includes('microsoft.com')) platform = 'Microsoft Edge';

            return {
              endpoint: parsed.endpoint.slice(0, 35) + '...',
              domain: url.hostname,
              platform,
              timezone: normalizeTimeZone(parsed.timezone, DEFAULT_TIMEZONE)
            };
          } catch {
            return {
              endpoint: 'Device subscription',
              domain: 'push-service',
              platform: 'Web Browser',
              timezone: DEFAULT_TIMEZONE
            };
          }
        });

        if (cronLogStr) try { lastCronLog = typeof cronLogStr === 'string' ? JSON.parse(cronLogStr) : cronLogStr; } catch {}
        if (bcastLogStr) try { lastBroadcastLog = typeof bcastLogStr === 'string' ? JSON.parse(bcastLogStr) : bcastLogStr; } catch {}

        return res.status(200).json({
          success: true,
          env: envStatus,
          subscriberCount,
          subscribersSample,
          isUsingCustomReminders: true,
          reminders: remindersList,
          lastCronLog,
          lastBroadcastLog
        });
      } catch (err: any) {
        console.error('Failed reading admin state from Redis:', err);
        return res.status(500).json({
          success: false,
          error: err?.message || 'Failed reading admin state from cloud database.'
        });
      }
    }

    return res.status(200).json({
      success: true,
      env: envStatus,
      subscriberCount: 0,
      subscribersSample: [],
      isUsingCustomReminders: true,
      reminders: remindersList,
      lastCronLog: null,
      lastBroadcastLog: null
    });
  }

  // ----------------------------------------------------------------------
  // POST: Execute Actions
  // ----------------------------------------------------------------------
  const { action, title, body, url, reminder, id, index } = req.body || {};

  if (!envStatus.redisConfigured) {
    return res.status(500).json({
      success: false,
      error: 'Redis is not configured. Set KV_REST_API_URL and KV_REST_API_TOKEN in Vercel.'
    });
  }

  // Web Push setup for dispatch actions
  if (action === 'broadcast' || action === 'trigger-cron') {
    const vapid = initVapid();
    if (!vapid.configured) {
      return res.status(500).json({ success: false, error: vapid.error });
    }
  }

  try {
    // 1. Worldwide Instant Broadcast
    if (action === 'broadcast') {
      if (!title || !body) {
        return res.status(400).json({ success: false, error: 'Title and body are required for broadcast.' });
      }

      const rawSubs = await getSubscriptions();
      if (rawSubs.length === 0) {
        return res.status(200).json({
          success: true,
          sentCount: 0,
          message: 'No subscribers registered yet.'
        });
      }

      const { sentCount, prunedCount, failedCount } = await dispatchWebPush(rawSubs, {
        title,
        body,
        url
      });

      const logData = {
        timestamp: new Date().toISOString(),
        title,
        body,
        sentCount,
        prunedCount,
        failedCount
      };
      await runRedis(['SET', 'maamulat_last_broadcast_log', JSON.stringify(logData)]);

      return res.status(200).json({
        success: true,
        message: `Broadcast delivered to ${sentCount} device(s).`,
        sentCount,
        prunedCount,
        failedCount
      });
    }

    // 2. Trigger Scheduled Reminder Immediately
    if (action === 'trigger-cron') {
      const rawSubs = await getSubscriptions();
      if (rawSubs.length === 0) {
        return res.status(200).json({
          success: true,
          sentCount: 0,
          message: 'No active subscribers found in database.'
        });
      }

      const activeReminders = await getStoredReminders();
      const reminderItem =
        activeReminders.find((r) => r.scheduleEnabled) ||
        activeReminders.find((r) => r.isDefault) ||
        activeReminders[0];

      if (!reminderItem) {
        return res.status(400).json({ success: false, error: 'No reminders available to trigger.' });
      }

      const { sentCount, prunedCount, failedCount } = await dispatchWebPush(rawSubs, reminderItem);

      const logData = {
        timestamp: new Date().toISOString(),
        reminder: reminderItem,
        sentCount,
        prunedCount,
        failedCount
      };
      await runRedis(['SET', 'maamulat_last_cron_log', JSON.stringify(logData)]);

      return res.status(200).json({
        success: true,
        message: `Triggered scheduled reminder to ${sentCount} device(s).`,
        reminder: reminderItem,
        sentCount,
        prunedCount,
        failedCount
      });
    }

    // 3. Update Single Reminder In-place
    if (action === 'update-reminder') {
      if (!reminder || (!reminder.id && index === undefined)) {
        return res.status(400).json({ success: false, error: 'Missing reminder data or id to update.' });
      }
      const updated = await updateStoredReminder(reminder, index);
      return res.status(200).json({
        success: true,
        message: 'Reminder updated successfully in cloud.',
        reminders: updated
      });
    }

    // 4. Add New Reminder
    if (action === 'add-reminder') {
      const itemToAdd = reminder || { title, body, url };
      if (!itemToAdd.title?.trim() || !itemToAdd.body?.trim()) {
        return res.status(400).json({ success: false, error: 'Title and body are required.' });
      }
      const updated = await addStoredReminder(itemToAdd);
      return res.status(200).json({
        success: true,
        message: 'New reminder added to cloud.',
        reminders: updated
      });
    }

    // 5. Delete Reminder
    if (action === 'delete-reminder') {
      const target = id !== undefined ? id : index;
      if (target === undefined) {
        return res.status(400).json({ success: false, error: 'Target id or index required.' });
      }
      const updated = await deleteStoredReminder(target);
      return res.status(200).json({
        success: true,
        message: 'Reminder deleted from cloud.',
        reminders: updated
      });
    }

    return res.status(400).json({ success: false, error: 'Invalid action provided.' });
  } catch (err: any) {
    const status = err instanceof HttpError ? err.status : 500;
    if (status >= 500) {
      console.error(`Admin action "${action}" failed:`, err);
    }
    return res.status(status).json({
      success: false,
      error: err?.message || 'Failed to persist changes to cloud database.'
    });
  }
}
