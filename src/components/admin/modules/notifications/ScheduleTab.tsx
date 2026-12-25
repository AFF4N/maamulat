import React, { useState } from 'react';
import { Clock, Copy, Check, Calendar, ArrowRight } from 'lucide-react';
import { toast } from 'sonner';
import type { AdminState } from '../../types';
import { formatScheduleDays, formatTimePkt12h } from './scheduleHelpers';

interface ScheduleTabProps {
  adminData: AdminState | null;
  onManageReminders?: () => void;
}

export const ScheduleTab: React.FC<ScheduleTabProps> = ({ adminData, onManageReminders }) => {
  const [copiedUrl, setCopiedUrl] = useState(false);

  const scheduledReminders = (adminData?.reminders || [])
    .filter((r) => r.scheduleEnabled)
    .sort((a, b) => (a.scheduleTimePkt || '21:00').localeCompare(b.scheduleTimePkt || '21:00'));

  const heartbeatPath = '/api/cron-remind?mode=schedule';
  const heartbeatFullUrl =
    typeof window !== 'undefined' && window.location?.origin
      ? `${window.location.origin}${heartbeatPath}`
      : heartbeatPath;

  const handleCopyHeartbeatUrl = async () => {
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard unavailable');
      }
      await navigator.clipboard.writeText(heartbeatFullUrl);
      setCopiedUrl(true);
      toast.success('Heartbeat URL copied', {
        description: 'Paste this into your cron-job.org job.'
      });
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      toast.error('Copy failed', { description: 'Could not access clipboard.' });
    }
  };

  return (
    <div className="space-y-6">
      {/* Active Admin-Controlled Schedules */}
      <div className="bg-white dark:bg-ink-850 p-5 rounded-3xl border border-paper-300 dark:border-ink-800 shadow-soft-sm space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-ink-900 dark:text-white flex items-center gap-1.5">
              <Calendar className="w-4 h-4 text-sage-600 dark:text-sage-400" />
              Active Scheduled Notifications ({scheduledReminders.length})
            </h2>
            <p className="text-xs text-ink-500 dark:text-ink-400">
              Delivered at each subscriber&apos;s own local timezone (e.g. 9:00 PM in PK and 9:00 PM in KL).
            </p>
          </div>
          {onManageReminders && (
            <button
              type="button"
              onClick={onManageReminders}
              className="px-3 py-1.5 rounded-xl bg-sage-50 hover:bg-sage-100 dark:bg-sage-950/50 dark:hover:bg-sage-900/60 text-sage-700 dark:text-sage-300 text-xs font-bold transition-colors tap-bounce flex items-center gap-1 shrink-0"
            >
              <span>Edit Schedules</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {scheduledReminders.length === 0 ? (
          <div className="p-4 rounded-2xl bg-paper-50 dark:bg-ink-800 border border-dashed border-paper-300 dark:border-ink-700 text-xs text-ink-500 dark:text-ink-400 text-center">
            No auto-scheduled reminders enabled yet. Turn on a reminder&apos;s schedule in{' '}
            <strong>Manage Reminders</strong> to deliver it automatically.
          </div>
        ) : (
          <div className="space-y-2">
            {scheduledReminders.map((rem, idx) => (
              <div
                key={rem.id || idx}
                className="p-3 rounded-2xl bg-paper-50 dark:bg-ink-800 border border-paper-200 dark:border-ink-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-ink-900 dark:text-white truncate">
                    {rem.title}
                  </div>
                  <div className="text-[11px] text-ink-500 dark:text-ink-400 truncate">
                    {rem.body}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="px-2.5 py-1 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[11px] font-bold flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {formatTimePkt12h(rem.scheduleTimePkt)} Local
                  </span>
                  <span className="px-2 py-1 rounded-xl bg-paper-200/80 dark:bg-ink-700 text-ink-600 dark:text-ink-300 text-[10px] font-semibold">
                    {formatScheduleDays(rem.scheduleDays)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Single External Heartbeat Setup */}
      <div className="bg-white dark:bg-ink-850 p-5 rounded-3xl border border-paper-300 dark:border-ink-800 shadow-soft-sm space-y-4">
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-sm font-bold text-ink-900 dark:text-white">
              Daily Automated Cron (cron-job.org)
            </h2>
            <p className="text-xs text-ink-500 dark:text-ink-400">
              One heartbeat job powers all scheduled notifications configured above.
            </p>
          </div>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300">
            Exact Time
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="p-3 rounded-xl bg-paper-50 dark:bg-ink-800 space-y-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-ink-400">
              Heartbeat Endpoint (One-Time Setup)
            </span>
            <div className="flex items-center justify-between gap-2">
              <code className="font-mono font-bold text-ink-900 dark:text-white truncate">
                GET {heartbeatPath}
              </code>
              <button
                type="button"
                onClick={handleCopyHeartbeatUrl}
                title="Copy full cron-job.org URL"
                className="px-2 py-1 rounded-lg bg-white dark:bg-ink-700 border border-paper-300 dark:border-ink-600 text-[10px] font-bold text-ink-700 dark:text-ink-200 hover:bg-paper-100 dark:hover:bg-ink-600 transition-colors flex items-center gap-1 shrink-0"
              >
                {copiedUrl ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                <span>{copiedUrl ? 'Copied' : 'Copy URL'}</span>
              </button>
            </div>
            <div className="text-[11px] text-ink-500 dark:text-ink-400">
              Checks every active subscriber timezone &amp; deduplicates each slot once per local day
            </div>
          </div>

          <div className="p-3 rounded-xl bg-paper-50 dark:bg-ink-800 space-y-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-ink-400">
              Recommended Interval on cron-job.org
            </span>
            <div className="font-bold text-ink-900 dark:text-white">
              Every 5 minutes (or every 1 minute)
            </div>
            <div className="text-[11px] text-ink-500 dark:text-ink-400">
              Use <code className="font-mono">*/5 * * * *</code> for :00/:15/:30 times, or{' '}
              <code className="font-mono">* * * * *</code> for any exact minute
            </div>
          </div>
        </div>

        {adminData && !adminData.env.cronSecretConfigured && (
          <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-900 dark:text-amber-200">
            <strong>Security Tip:</strong> Set <code className="font-mono">CRON_SECRET</code> in Vercel
            Environment Variables and pass{' '}
            <code className="font-mono">Authorization: Bearer &lt;CRON_SECRET&gt;</code> in your{' '}
            <code className="font-mono">cron-job.org</code> job headers.
          </div>
        )}

        {adminData?.lastCronLog && (
          <div className="p-3.5 rounded-2xl bg-paper-100 dark:bg-ink-800 border border-paper-200 dark:border-ink-700 space-y-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-ink-500 dark:text-ink-400">
              Last Automated Execution
            </span>
            <div className="text-xs font-semibold text-ink-900 dark:text-white">
              {adminData.lastCronLog.reminder?.title || 'Daily Reminder'}
            </div>
            <p className="text-xs text-ink-600 dark:text-ink-300">
              {adminData.lastCronLog.reminder?.body}
            </p>
            <div className="flex flex-wrap items-center gap-2 text-[10px] text-ink-500 dark:text-ink-400 pt-1">
              <span>{new Date(adminData.lastCronLog.timestamp).toLocaleString()}</span>
              {adminData.lastCronLog.timeZone && (
                <>
                  <span>•</span>
                  <span className="font-mono">{adminData.lastCronLog.timeZone}</span>
                </>
              )}
              <span>•</span>
              <span className="text-emerald-600 font-semibold">
                {adminData.lastCronLog.sentCount} delivered
              </span>
              <span>•</span>
              <span>{adminData.lastCronLog.prunedCount} cleaned</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
