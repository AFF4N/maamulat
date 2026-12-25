import React, { useState } from 'react';
import {
  Plus,
  RotateCw,
  Pencil,
  X,
  Check,
  Send,
  Trash2,
  Clock,
  Copy
} from 'lucide-react';
import { toast } from 'sonner';
import type { ReminderItem } from '../../types';
import { adminPost } from '../../../../utils/apiUtils';
import {
  ALL_DAYS,
  WEEKDAY_OPTIONS,
  formatScheduleDays,
  formatTimePkt12h,
  toggleScheduleDay
} from './scheduleHelpers';

interface RemindersTabProps {
  remindersList: ReminderItem[];
  subscriberCount: number;
  pin: string;
  onRefresh: () => Promise<any> | any;
  onRemindersUpdated?: (reminders: ReminderItem[]) => void;
}


export const RemindersTab: React.FC<RemindersTabProps> = ({
  remindersList,
  subscriberCount,
  pin,
  onRefresh,
  onRemindersUpdated
}) => {
  // Inline edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<{
    title: string;
    body: string;
    url: string;
    scheduleEnabled: boolean;
    scheduleTimePkt: string;
    scheduleDays: number[];
  }>({
    title: '',
    body: '',
    url: '',
    scheduleEnabled: false,
    scheduleTimePkt: '21:00',
    scheduleDays: [...ALL_DAYS]
  });
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [actionInProgressId, setActionInProgressId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // New reminder form
  const [newTitle, setNewTitle] = useState('');
  const [newBody, setNewBody] = useState('');
  const [newUrl, setNewUrl] = useState('/?action=missing-reports');
  const [newScheduleEnabled, setNewScheduleEnabled] = useState(false);
  const [newScheduleTimePkt, setNewScheduleTimePkt] = useState('21:00');
  const [newScheduleDays, setNewScheduleDays] = useState<number[]>([...ALL_DAYS]);
  const [isAddingReminder, setIsAddingReminder] = useState(false);
  const [sendingReminderIdx, setSendingReminderIdx] = useState<number | null>(null);
  const isMutating = actionInProgressId !== null || isSavingEdit || isAddingReminder;

  const handleStartEditing = (item: ReminderItem) => {
    setEditingId(item.id || null);
    setEditForm({
      title: item.title,
      body: item.body,
      url: item.url || '/?action=missing-reports',
      scheduleEnabled: Boolean(item.scheduleEnabled),
      scheduleTimePkt: item.scheduleTimePkt || '21:00',
      scheduleDays:
        item.scheduleDays && item.scheduleDays.length > 0 ? [...item.scheduleDays] : [...ALL_DAYS]
    });
  };

  const handleCancelEditing = () => {
    setEditingId(null);
    setEditForm({
      title: '',
      body: '',
      url: '',
      scheduleEnabled: false,
      scheduleTimePkt: '21:00',
      scheduleDays: [...ALL_DAYS]
    });
  };

  const handleSaveEdit = async (item: ReminderItem, idx: number) => {
    if (!editForm.title.trim() || !editForm.body.trim()) {
      toast.error('Title and body required', {
        description: 'Reminder title and body cannot be empty.'
      });
      return;
    }
    setIsSavingEdit(true);
    try {
      const { ok, data } = await adminPost(
        pin,
        {
          action: 'update-reminder',
          index: idx,
          reminder: {
            id: item.id,
            title: editForm.title.trim(),
            body: editForm.body.trim(),
            url: editForm.url.trim() || '/?action=missing-reports',
            scheduleEnabled: editForm.scheduleEnabled,
            scheduleTimePkt: editForm.scheduleTimePkt,
            scheduleDays: editForm.scheduleDays
          }
        },
        'Failed updating reminder in cloud.'
      );
      if (ok) {
        if (Array.isArray(data.reminders) && onRemindersUpdated) {
          onRemindersUpdated(data.reminders);
        } else {
          await onRefresh();
        }
        setEditingId(null);
        toast.success('Reminder updated', {
          description: editForm.scheduleEnabled
            ? `Scheduled for ${formatTimePkt12h(editForm.scheduleTimePkt)} Local • ${formatScheduleDays(editForm.scheduleDays)}`
            : 'Saved to cloud (manual only).'
        });
      } else {
        toast.error('Update failed', { description: data.error || 'Failed updating reminder' });
      }
    } catch (e: any) {
      toast.error('Network error', { description: e.message });
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleToggleSchedule = async (item: ReminderItem, idx: number) => {
    const nextEnabled = !item.scheduleEnabled;
    const scheduleTime = item.scheduleTimePkt || '21:00';
    const scheduleDays =
      item.scheduleDays && item.scheduleDays.length > 0 ? item.scheduleDays : [...ALL_DAYS];
    setActionInProgressId(item.id || `idx_${idx}`);
    try {
      const { ok, data } = await adminPost(
        pin,
        {
          action: 'update-reminder',
          index: idx,
          reminder: {
            id: item.id,
            scheduleEnabled: nextEnabled,
            scheduleTimePkt: scheduleTime,
            scheduleDays
          }
        },
        'Failed updating schedule in cloud.'
      );
      if (ok) {
        if (Array.isArray(data.reminders) && onRemindersUpdated) {
          onRemindersUpdated(data.reminders);
        } else {
          await onRefresh();
        }
        if (nextEnabled) {
          toast.success('Auto-schedule enabled', {
            description: `${formatTimePkt12h(scheduleTime)} Local • ${formatScheduleDays(scheduleDays)}`
          });
        } else {
          toast.info('Auto-schedule paused', {
            description: `"${item.title}" won't fire automatically.`
          });
        }
      } else {
        toast.error('Schedule update failed', {
          description: data.error || 'Failed updating schedule'
        });
      }
    } catch (e: any) {
      toast.error('Network error', { description: e.message });
    } finally {
      setActionInProgressId(null);
    }
  };

  const handleCopyCronUrl = async (item: ReminderItem) => {
    if (!item.id) return;
    const origin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
    const url = `${origin}/api/cron-remind?id=${encodeURIComponent(item.id)}`;
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard unavailable');
      }
      await navigator.clipboard.writeText(url);
      setCopiedId(item.id);
      toast.success('Cron URL copied', { description: 'Ready to paste into cron-job.org.' });
      setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 2000);
    } catch {
      toast.error('Copy failed', { description: 'Could not access clipboard.' });
    }
  };

  const handleAddReminder = async () => {
    if (!newTitle.trim() || !newBody.trim()) return;
    const wasScheduled = newScheduleEnabled;
    const chosenTime = newScheduleTimePkt;
    const chosenDays = [...newScheduleDays];
    setIsAddingReminder(true);
    try {
      const { ok, data } = await adminPost(
        pin,
        {
          action: 'add-reminder',
          reminder: {
            title: newTitle.trim(),
            body: newBody.trim(),
            url: newUrl.trim() || '/?action=missing-reports',
            scheduleEnabled: newScheduleEnabled,
            scheduleTimePkt: newScheduleTimePkt,
            scheduleDays: newScheduleDays
          }
        },
        'Failed adding reminder to cloud.'
      );
      if (ok) {
        if (Array.isArray(data.reminders) && onRemindersUpdated) {
          onRemindersUpdated(data.reminders);
        } else {
          await onRefresh();
        }
        setNewTitle('');
        setNewBody('');
        setNewUrl('/?action=missing-reports');
        setNewScheduleEnabled(false);
        setNewScheduleTimePkt('21:00');
        setNewScheduleDays([...ALL_DAYS]);
        toast.success('Reminder added', {
          description: wasScheduled
            ? `Scheduled for ${formatTimePkt12h(chosenTime)} Local • ${formatScheduleDays(chosenDays)}`
            : 'Saved to cloud (manual only).'
        });
      } else {
        toast.error('Failed to add reminder', {
          description: data.error || 'Failed adding reminder'
        });
      }
    } catch (e: any) {
      toast.error('Network error', { description: e.message });
    } finally {
      setIsAddingReminder(false);
    }
  };

  const handleDeleteReminder = async (item: ReminderItem, idx: number) => {
    if (remindersList.length <= 1) {
      toast.error('Cannot delete last reminder', {
        description: 'You must keep at least one reminder in the cloud.'
      });
      return;
    }
    const ok = window.confirm(`Delete "${item.title}" from cloud database?`);
    if (!ok) return;

    setActionInProgressId(item.id || `idx_${idx}`);
    try {
      const { ok: resOk, data } = await adminPost(
        pin,
        {
          action: 'delete-reminder',
          id: item.id,
          index: idx
        },
        'Failed deleting reminder from cloud.'
      );
      if (resOk) {
        if (Array.isArray(data.reminders) && onRemindersUpdated) {
          onRemindersUpdated(data.reminders);
        } else {
          await onRefresh();
        }
        if (editingId === item.id) setEditingId(null);
        toast.success('Reminder deleted', {
          description: `"${item.title}" removed from cloud.`
        });
      } else {
        toast.error('Delete failed', { description: data.error || 'Failed deleting reminder' });
      }
    } catch (e: any) {
      toast.error('Network error', { description: e.message });
    } finally {
      setActionInProgressId(null);
    }
  };

  const handleSendSpecificReminder = async (item: ReminderItem, idx: number) => {
    const ok = window.confirm(
      `Broadcast "${item.title}" now to all ${subscriberCount} subscribed device(s)?`
    );
    if (!ok) return;

    setSendingReminderIdx(idx);
    try {
      const { ok: resOk, data } = await adminPost(
        pin,
        {
          action: 'broadcast',
          title: item.title,
          body: item.body,
          url: item.url || '/?action=missing-reports'
        },
        'Failed to dispatch notification'
      );
      if (resOk) {
        toast.success('Notification sent', {
          description: `Delivered to ${data.sentCount} device(s).`
        });
        await onRefresh();
      } else {
        toast.error('Send failed', { description: data.error || 'Failed sending reminder' });
      }
    } catch (e: any) {
      toast.error('Network error', { description: e.message });
    } finally {
      setSendingReminderIdx(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-ink-850 p-4 rounded-2xl border border-paper-300 dark:border-ink-800 shadow-soft-sm">
        <div>
          <h2 className="text-sm font-bold text-ink-900 dark:text-white">
            Scheduled Reminders
          </h2>
          <p className="text-xs text-ink-500 dark:text-ink-400">
            Managed directly in your cloud database (Upstash Redis). Enable any reminder&apos;s schedule to deliver it automatically.
          </p>
        </div>
      </div>

      <div className="bg-white dark:bg-ink-850 p-4 rounded-2xl border border-paper-300 dark:border-ink-800 shadow-soft-sm space-y-3">
        <span className="text-xs font-bold text-ink-900 dark:text-white flex items-center gap-1.5">
          <Plus className="w-4 h-4 text-sage-600 dark:text-sage-400" />
          Add New Reminder to Rotation
        </span>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            placeholder="Title (e.g. فرمانِ نبوی ﷺ | فضیلت)"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            className="text-xs px-3 py-2 rounded-xl border border-paper-300 dark:border-ink-700 bg-paper-50 dark:bg-ink-800 text-ink-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-sage-500"
          />
          <input
            type="text"
            placeholder="Body (Dua, Hadith, or habit reminder)"
            value={newBody}
            onChange={(e) => setNewBody(e.target.value)}
            className="text-xs px-3 py-2 rounded-xl border border-paper-300 dark:border-ink-700 bg-paper-50 dark:bg-ink-800 text-ink-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-sage-500"
          />
          <input
            type="text"
            placeholder="URL (e.g. /?action=missing-reports)"
            value={newUrl}
            onChange={(e) => setNewUrl(e.target.value)}
            className="text-xs font-mono px-3 py-2 rounded-xl border border-paper-300 dark:border-ink-700 bg-paper-50 dark:bg-ink-800 text-ink-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-sage-500"
          />
        </div>
        <div className="p-3 rounded-xl bg-paper-50 dark:bg-ink-800/80 border border-paper-200 dark:border-ink-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-xs font-semibold text-ink-800 dark:text-ink-200 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={newScheduleEnabled}
              onChange={(e) => setNewScheduleEnabled(e.target.checked)}
              className="rounded border-paper-400 text-sage-600 focus:ring-sage-500"
            />
            <span>Auto-schedule this reminder</span>
          </label>
          {newScheduleEnabled && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <input
                  type="time"
                  aria-label="New reminder schedule time (Local)"
                  value={newScheduleTimePkt}
                  onChange={(e) => setNewScheduleTimePkt(e.target.value)}
                  className="text-xs font-mono px-2.5 py-1 rounded-lg border border-paper-300 dark:border-ink-700 bg-white dark:bg-ink-850 text-ink-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-sage-500"
                />
                <span className="text-[10px] font-bold text-ink-500 uppercase">Local Time</span>
              </div>
              <div className="flex items-center gap-1">
                {WEEKDAY_OPTIONS.map((day) => {
                  const active = newScheduleDays.includes(day.value);
                  return (
                    <button
                      key={day.value}
                      type="button"
                      onClick={() => setNewScheduleDays((prev) => toggleScheduleDay(prev, day.value))}
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition-colors ${
                        active
                          ? 'bg-sage-600 text-white'
                          : 'bg-paper-200/70 dark:bg-ink-700 text-ink-500 dark:text-ink-400'
                      }`}
                    >
                      {day.short}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={handleAddReminder}
          disabled={isMutating || !newTitle.trim() || !newBody.trim()}
          className="px-3.5 py-1.5 rounded-xl bg-sage-600 hover:bg-sage-700 text-xs font-bold text-white transition-colors tap-bounce shadow-sm disabled:opacity-50 flex items-center gap-1.5"
        >
          {isAddingReminder ? (
            <>
              <RotateCw className="w-3.5 h-3.5 animate-spin" />
              <span>Adding to Cloud...</span>
            </>
          ) : (
            <>
              <Plus className="w-3.5 h-3.5" />
              <span>Add to Cloud Rotation</span>
            </>
          )}
        </button>
      </div>

      <div className="space-y-2.5">
        {remindersList.map((item, idx) => {
          const isScheduled = Boolean(item.scheduleEnabled);
          const isEditing = editingId === (item.id || `rem_${idx}`);

          if (isEditing) {
            return (
              <div
                key={item.id || idx}
                className="p-4 rounded-2xl bg-white dark:bg-ink-850 border border-sage-500/60 shadow-soft-md space-y-3 transition-all"
              >
                <div className="flex items-center justify-between pb-1 border-b border-paper-200 dark:border-ink-800">
                  <span className="text-xs font-bold text-sage-700 dark:text-sage-300 flex items-center gap-1.5">
                    <Pencil className="w-3.5 h-3.5" />
                    Edit Reminder #{idx + 1}
                  </span>
                  <button
                    type="button"
                    onClick={handleCancelEditing}
                    disabled={isSavingEdit}
                    className="p-1 rounded-lg text-ink-400 hover:text-ink-700 dark:hover:text-white transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-2.5">
                  <div>
                    <label className="block text-[10px] font-bold text-ink-500 uppercase tracking-wider mb-1">
                      Reminder Title
                    </label>
                    <input
                      type="text"
                      value={editForm.title}
                      onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
                      className="w-full text-xs font-semibold px-3 py-2 rounded-xl border border-paper-300 dark:border-ink-700 bg-paper-50 dark:bg-ink-800 text-ink-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-sage-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-ink-500 uppercase tracking-wider mb-1">
                      Message Body (Urdu, Arabic, or English)
                    </label>
                    <textarea
                      rows={3}
                      value={editForm.body}
                      onChange={(e) => setEditForm({ ...editForm, body: e.target.value })}
                      className="w-full text-xs px-3 py-2 rounded-xl border border-paper-300 dark:border-ink-700 bg-paper-50 dark:bg-ink-800 text-ink-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-sage-500 leading-relaxed"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-ink-500 uppercase tracking-wider mb-1">
                      Destination URL
                    </label>
                    <input
                      type="text"
                      value={editForm.url}
                      onChange={(e) => setEditForm({ ...editForm, url: e.target.value })}
                      placeholder="/?action=missing-reports"
                      className="w-full text-xs font-mono px-3 py-2 rounded-xl border border-paper-300 dark:border-ink-700 bg-paper-50 dark:bg-ink-800 text-ink-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-sage-500"
                    />
                  </div>

                  <div className="p-3 rounded-xl bg-paper-50 dark:bg-ink-800 border border-paper-200 dark:border-ink-700 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="flex items-center gap-2 text-xs font-bold text-ink-800 dark:text-ink-200 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={editForm.scheduleEnabled}
                          onChange={(e) =>
                            setEditForm({ ...editForm, scheduleEnabled: e.target.checked })
                          }
                          className="rounded border-paper-400 text-sage-600 focus:ring-sage-500"
                        />
                        <span>Auto-Schedule Delivery (User&apos;s Local Time)</span>
                      </label>
                      {editForm.scheduleEnabled && (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="time"
                            aria-label="Edit reminder schedule time (Local)"
                            value={editForm.scheduleTimePkt}
                            onChange={(e) =>
                              setEditForm({ ...editForm, scheduleTimePkt: e.target.value })
                            }
                            className="text-xs font-mono px-2.5 py-1 rounded-lg border border-paper-300 dark:border-ink-700 bg-white dark:bg-ink-850 text-ink-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-sage-500"
                          />
                          <span className="text-[10px] font-bold text-ink-500 uppercase">Local</span>
                        </div>
                      )}
                    </div>
                    {editForm.scheduleEnabled && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {WEEKDAY_OPTIONS.map((day) => {
                          const active = editForm.scheduleDays.includes(day.value);
                          return (
                            <button
                              key={day.value}
                              type="button"
                              onClick={() =>
                                setEditForm({
                                  ...editForm,
                                  scheduleDays: toggleScheduleDay(editForm.scheduleDays, day.value)
                                })
                              }
                              className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition-colors ${
                                active
                                  ? 'bg-sage-600 text-white'
                                  : 'bg-paper-200/70 dark:bg-ink-700 text-ink-500 dark:text-ink-400'
                              }`}
                            >
                              {day.short}
                            </button>
                          );
                        })}
                        {editForm.scheduleDays.length < 7 && (
                          <button
                            type="button"
                            onClick={() => setEditForm({ ...editForm, scheduleDays: [...ALL_DAYS] })}
                            className="text-[10px] font-semibold text-sage-600 dark:text-sage-400 underline ml-1"
                          >
                            Every day
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleCancelEditing}
                      disabled={isSavingEdit}
                      className="px-3 py-1.5 rounded-xl border border-paper-300 dark:border-ink-700 text-xs font-semibold text-ink-600 dark:text-ink-400 hover:bg-paper-100 dark:hover:bg-ink-800 transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveEdit(item, idx)}
                      disabled={isSavingEdit || !editForm.title.trim() || !editForm.body.trim()}
                      className="px-3.5 py-1.5 rounded-xl bg-sage-600 hover:bg-sage-700 text-white text-xs font-bold transition-all tap-bounce shadow-sm flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {isSavingEdit ? (
                        <>
                          <RotateCw className="w-3.5 h-3.5 animate-spin" />
                          <span>Saving...</span>
                        </>
                      ) : (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>Save to Cloud</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            );
          }

          return (
            <div
              key={item.id || idx}
              className={`p-4 rounded-2xl bg-white dark:bg-ink-850 border shadow-soft-sm flex flex-col sm:flex-row sm:items-start justify-between gap-3 group transition-all ${
                isScheduled
                  ? 'border-emerald-300/80 dark:border-emerald-800/60 ring-1 ring-emerald-400/20 dark:ring-emerald-500/15'
                  : 'border-paper-300 dark:border-ink-800'
              }`}
            >
              <div className="flex items-start gap-3 min-w-0 flex-1">
                <span className="w-6 h-6 rounded-lg bg-paper-100 dark:bg-ink-800 text-[10px] font-bold text-ink-600 dark:text-ink-400 flex items-center justify-center shrink-0 mt-0.5">
                  #{idx + 1}
                </span>
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-ink-900 dark:text-white">
                      {item.title}
                    </span>
                  </div>
                  <p className="text-xs text-ink-600 dark:text-ink-300 leading-snug">
                    {item.body}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => handleToggleSchedule(item, idx)}
                      disabled={isMutating}
                      title={
                        item.scheduleEnabled
                          ? 'Click to pause automatic schedule'
                          : 'Click to enable automatic schedule'
                      }
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold flex items-center gap-1 transition-colors disabled:opacity-50 ${
                        item.scheduleEnabled
                          ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-200/80 dark:hover:bg-emerald-900/60'
                          : 'bg-paper-100 dark:bg-ink-800 text-ink-500 dark:text-ink-400 hover:bg-paper-200 dark:hover:bg-ink-700'
                      }`}
                    >
                      <Clock className="w-2.5 h-2.5" />
                      {item.scheduleEnabled
                        ? `${formatTimePkt12h(item.scheduleTimePkt)} Local • ${formatScheduleDays(item.scheduleDays)}`
                        : 'Auto-Schedule Off'}
                    </button>
                    {item.url && item.url !== '/?action=missing-reports' && (
                      <span className="text-[10px] font-mono text-ink-400 dark:text-ink-500 bg-paper-100 dark:bg-ink-800 px-1.5 py-0.5 rounded">
                        Opens: {item.url}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 self-end sm:self-start pt-1 sm:pt-0">
                <button
                  type="button"
                  onClick={() => handleSendSpecificReminder(item, idx)}
                  disabled={sendingReminderIdx === idx}
                  title="Send this specific reminder now to all devices worldwide"
                  className="px-2.5 py-1.5 rounded-xl bg-sage-50 hover:bg-sage-100 dark:bg-sage-950/50 dark:hover:bg-sage-900/60 text-sage-700 dark:text-sage-300 text-xs font-bold transition-all tap-bounce flex items-center gap-1.5 border border-sage-200/60 dark:border-sage-800/40 disabled:opacity-50"
                >
                  {sendingReminderIdx === idx ? (
                    <RotateCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>Send Now</span>
                </button>

                {item.id && (
                  <button
                    type="button"
                    onClick={() => handleCopyCronUrl(item)}
                    title="Copy direct cron-job.org URL for this reminder"
                    className="p-1.5 rounded-lg text-ink-400 hover:text-sage-600 dark:hover:text-sage-400 hover:bg-paper-100 dark:hover:bg-ink-800 transition-colors opacity-80 group-hover:opacity-100 shrink-0"
                  >
                    {copiedId === item.id ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleStartEditing(item)}
                  disabled={isMutating}
                  title="Edit this reminder"
                  className="p-1.5 rounded-lg text-ink-400 hover:text-sage-600 dark:hover:text-sage-400 hover:bg-paper-100 dark:hover:bg-ink-800 transition-colors opacity-80 group-hover:opacity-100 disabled:opacity-40 shrink-0"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => handleDeleteReminder(item, idx)}
                  disabled={isMutating}
                  title="Delete reminder"
                  className="p-1.5 rounded-lg text-ink-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-paper-100 dark:hover:bg-ink-800 transition-colors opacity-70 group-hover:opacity-100 shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
