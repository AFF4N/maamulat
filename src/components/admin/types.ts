export type AdminModule = 'notifications' | 'storage' | 'system';

export interface ReminderItem {
  id?: string;
  title: string;
  body: string;
  url?: string;
  isDefault?: boolean;
  scheduleEnabled?: boolean;
  scheduleTimePkt?: string;
  scheduleDays?: number[];
}

export interface SubscriberDevice {
  endpoint: string;
  domain: string;
  platform?: string;
  timezone?: string;
}

export interface AdminState {
  env: {
    redisConfigured: boolean;
    vapidConfigured: boolean;
    cronSecretConfigured: boolean;
    customPinSet: boolean;
  };
  subscriberCount: number;
  subscribersSample: SubscriberDevice[];
  isUsingCustomReminders: boolean;
  reminders: ReminderItem[];
  lastCronLog: {
    timestamp: string;
    dateLocal?: string;
    timeZone?: string;
    reminder?: ReminderItem;
    sentCount: number;
    prunedCount: number;
    failedCount: number;
  } | null;
  lastBroadcastLog: {
    timestamp: string;
    title: string;
    body: string;
    sentCount: number;
    prunedCount: number;
    failedCount: number;
  } | null;
  scheduleConfig: {
    timePkt: string;
    cronExpression: string;
    enabled: boolean;
    description?: string;
  };
}
