import type { MaamulatState, DayRecord } from '../types';
import { formatUrduDate, formatUrduHijriDate, getUrduDayName, format12HourTime } from './dateUtils';
import { formatHasanat, toUrduDigits } from './formatUtils';
import { DEFAULT_SLEEP_TIME, DEFAULT_WAKE_TIME } from './defaultTasks';

/**
 * Locks a 12-hour time string (e.g. "12:00 AM") into a single unbroken LTR BiDi run
 * inside RTL Urdu lines by placing LRM (\u200E) before the digits and before the space
 * preceding AM/PM so Unicode Rule N1 resolves the space as LTR instead of RTL.
 */
function formatBidiSafeTime(rawTime: string, fallback: string): string {
  const formatted = format12HourTime(rawTime || fallback, fallback);
  if (formatted === '--') return '--';
  // Insert \u200E before the time and between the digits and AM/PM space
  const locked = formatted.replace(/\s+(AM|PM)$/i, '\u200E $1');
  return `\u200E${locked}\u200E`;
}

/**
 * Generates the authentic WhatsApp formatted text report
 * matching the user's daily spiritual habit tracker.
 */
export function generateWhatsAppReport(state: MaamulatState): string {
  const urduDate = formatUrduDate(state.todayDate);
  const dayName = getUrduDayName(state.todayDate);
  const hijriDate = formatUrduHijriDate(state.todayDate, state.hijriAdjustment ?? 0);

  const lines: string[] = [];

  // Goal & Date Header (e.g. *ہدف یوم:* 7/40)
  // TODO(legacy-migration): Remove chillaDay/chillaMaxDays fallback once all users have migrated to goalDay/goalMaxDays.
  const currentDay = state.goalDay ?? state.chillaDay ?? 1;
  const targetDays = state.goalMaxDays ?? state.chillaMaxDays ?? 40;
  lines.push(`*ہدف یوم:* ${currentDay}/${targetDays}`);
  lines.push(`*تاریخ:* ${urduDate}${dayName ? ` (${dayName})` : ''}`);
  if (hijriDate) {
    lines.push(hijriDate);
  }
  lines.push('');

  // Active categories & tasks
  const categories = state.categories && state.categories.length > 0
    ? state.categories.filter(c => !c.hidden)
    : [];

  categories.forEach((cat) => {
    const catTasks = state.tasks.filter(
      t => t.category === cat.id && !t.hidden && !t.excludeFromReport
    );
    if (catTasks.length === 0) return;

    // Category Header (e.g. *🟢 سنتوں پر عمل*)
    lines.push(`*${cat.emoji} ${cat.urdu}*`);

    // Tasks under category
    catTasks.forEach((task) => {
      const status = task.completed ? '✅' : '❌';
      const countSuffix = task.baseHasanat !== undefined && task.targetCount ? ` ${toUrduDigits(task.targetCount)}` : '';
      lines.push(`${task.emoji}${task.urduTitle}${countSuffix} ${status}`);
    });

    // If salah, include Takbeer-e-Oola count
    if (cat.id === 'salah' && state.takbeerOola !== undefined) {
      lines.push(`🔸تکبیر اولی ${state.takbeerOola}/5`);
    }

    lines.push('');
  });

  // Sleep & Wake times (omitted when user removed Sleep & Wake section in Customizer)
  if (state.showSleepWakeCard !== false) {
    const defaultSleep = state.defaultSleepTime || DEFAULT_SLEEP_TIME;
    const defaultWake = state.defaultWakeTime || DEFAULT_WAKE_TIME;
    const formattedSleep = formatBidiSafeTime(state.sleepTime || defaultSleep, defaultSleep);
    const formattedWake = formatBidiSafeTime(state.wakeTime || defaultWake, defaultWake);
    lines.push('*🟤 سونے اور جاگنے کا وقت*');
    lines.push(`🟫 سونے کا وقت: ${formattedSleep}`);
    lines.push(`🟫 جاگنے کا وقت: ${formattedWake}`);
  } else if (lines[lines.length - 1] === '') {
    lines.pop();
  }

  return lines.join('\n');
}

/**
 * Builds a direct WhatsApp click-to-chat URL
 */
export function buildWhatsAppLink(phone: string, text: string): string {
  // clean up phone digits
  const cleanPhone = phone.replace(/[^0-9]/g, '');
  const encoded = encodeURIComponent(text);
  if (cleanPhone) {
    return `https://wa.me/${cleanPhone}?text=${encoded}`;
  }
  return `https://wa.me/?text=${encoded}`;
}

/**
 * Retrieves the full WhatsApp report for a past DayRecord.
 * 1. Checks if a pre-generated reportText snapshot exists.
 * 2. Or regenerates from the tasks snapshot if preserved.
 * 3. Falls back cleanly to summary stats for legacy day records.
 */
export function getReportForDayRecord(record: DayRecord, state: MaamulatState): string {
  if (record.reportText) {
    return record.reportText;
  }

  if (record.tasks && record.tasks.length > 0) {
    return generateWhatsAppReport({
      ...state,
      todayDate: record.date,
      goalDay: record.goalDay,
      goalMaxDays: record.goalMaxDays,
      takbeerOola: record.takbeerOola,
      sleepTime: record.sleepTime,
      wakeTime: record.wakeTime,
      tasks: record.tasks,
    });
  }

  // TODO(legacy-migration): Remove legacy DayRecord summary fallback once all history records include full task snapshots.
  // Fallback for legacy day records without full task snapshot
  const lines: string[] = [];
  lines.push(`*ہدف یوم:* ${record.goalDay || 1}/${record.goalMaxDays || 40}`);
  const dayName = record.date ? getUrduDayName(record.date) : '';
  const dateStr = record.urduDate || record.date;
  lines.push(`*تاریخ:* ${dateStr}${dayName ? ` (${dayName})` : ''}`);
  const hijriDate = record.hijriDate || (record.date ? formatUrduHijriDate(record.date, state.hijriAdjustment ?? 0) : '');
  if (hijriDate) {
    lines.push(hijriDate);
  }
  lines.push('');
  lines.push(`*📊 تکمیل معمولات:* ${record.completedCount}/${record.totalCount}`);
  lines.push(`*🔸 تکبیر اولی:* ${record.takbeerOola}/5`);
  lines.push(`*✨ کمائے گئے حسنات:* +${formatHasanat(record.hasanatEarned)}`);
  lines.push('');
  if (state.showSleepWakeCard !== false) {
    const defaultSleep = state.defaultSleepTime || DEFAULT_SLEEP_TIME;
    const defaultWake = state.defaultWakeTime || DEFAULT_WAKE_TIME;
    lines.push('*🟤 سونے اور جاگنے کا وقت*');
    lines.push(`🟫 سونے کا وقت: ${formatBidiSafeTime(record.sleepTime || defaultSleep, defaultSleep)}`);
    lines.push(`🟫 جاگنے کا وقت: ${formatBidiSafeTime(record.wakeTime || defaultWake, defaultWake)}`);
  } else if (lines[lines.length - 1] === '') {
    lines.pop();
  }

  return lines.join('\n');
}
