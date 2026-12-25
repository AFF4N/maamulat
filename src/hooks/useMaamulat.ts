import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import type { MaamulatState, DayRecord, CategoryConfig, MaamulatTask } from '../types';
import {
  DEFAULT_TASKS,
  DEFAULT_CATEGORIES,
  LEGACY_DEFAULT_HASANAT,
  DEFAULT_SLEEP_TIME,
  DEFAULT_WAKE_TIME,
} from '../utils/defaultTasks';
import { estimateTilawatHasanat, extractDhikrCount, removeDhikrCountFromTitle } from '../utils/formatUtils';
import { isSafeHttpUrl } from '../utils/backupUtils';
import {
  getTodayLocalDateString,
  formatUrduDate,
  formatUrduHijriDate,
  getDayDifference,
  addDays,
  isRamadanDate,
  RAMADAN_HASANAT_MULTIPLIER,
} from '../utils/dateUtils';
import {
  calculateStreakDetails,
} from '../utils/streakUtils';
import {
  isCompletionQualified,
} from '../constants';
import confetti from 'canvas-confetti';
import { generateWhatsAppReport } from '../utils/reportGenerator';

const STORAGE_KEY = 'maamulat_state_v2';

function getHasanatMultiplier(dateStr: string, hijriAdjustment?: number): number {
  return isRamadanDate(dateStr, hijriAdjustment ?? 0) ? RAMADAN_HASANAT_MULTIPLIER : 1;
}

function getInitialState(): MaamulatState {
  const todayStr = getTodayLocalDateString();

  // Check URL query parameter for ?murrabi=
  let initialMurrabi = '';
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const mParam = params.get('murrabi') || params.get('m');
    if (mParam) {
      initialMurrabi = mParam;
    }
  }

  const defaultState: MaamulatState = {
    version: 2,
    todayDate: todayStr,
    goalDay: 1,
    goalMaxDays: 40,
    syncGoalWithStreak: false,
    hijriAdjustment: 0,
    streak: {
      current: 1,
      highest: 1,
      lastActiveDate: todayStr,
    },
    totalHasanat: 0,
    takbeerOola: 0,
    sleepTime: DEFAULT_SLEEP_TIME,
    wakeTime: DEFAULT_WAKE_TIME,
    defaultSleepTime: DEFAULT_SLEEP_TIME,
    defaultWakeTime: DEFAULT_WAKE_TIME,
    showSleepWakeCard: true,
    categories: DEFAULT_CATEGORIES,
    tasks: DEFAULT_TASKS,
    history: [],
    murrabiContact: initialMurrabi || undefined,
  };

  if (typeof window === 'undefined') {
    return defaultState;
  }

  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(defaultState));
      return defaultState;
    }

    const parsed: any = JSON.parse(stored);

    // TODO(legacy-migration): Remove chillaDay/chillaMaxDays -> goalDay/goalMaxDays migration once all users have migrated.
    // Migration from old chillaDay/chillaMaxDays to goalDay/goalMaxDays if needed
    if (parsed.goalDay === undefined) {
      parsed.goalDay = parsed.chillaDay ?? 1;
    }
    if (parsed.goalMaxDays === undefined) {
      parsed.goalMaxDays = parsed.chillaMaxDays ?? 40;
    }

    // If murrabi param was supplied in URL, update state
    if (initialMurrabi && parsed.murrabiContact !== initialMurrabi) {
      parsed.murrabiContact = initialMurrabi;
    }

    // Initialize or preserve categories configuration
    if (!parsed.categories || !Array.isArray(parsed.categories) || parsed.categories.length === 0) {
      parsed.categories = DEFAULT_CATEGORIES;
    } else {
      // TODO(legacy-migration): Remove this Dhikr category title cleanup once all users have migrated off hardcoded "(100x)" / "(۱۰۰ مرتبہ)" titles.
      parsed.categories = parsed.categories.map((cat: any) => {
        if (cat.id === 'dhikr_morning') {
          return {
            ...cat,
            urdu: cat.urdu === 'ذکر صبح (۱۰۰ مرتبہ)' ? 'ذکر صبح' : cat.urdu,
            english: cat.english === 'Morning Dhikr (100x)' ? 'Morning Dhikr' : cat.english,
          };
        }
        if (cat.id === 'dhikr_evening') {
          return {
            ...cat,
            urdu: cat.urdu === 'ذکر شام (۱۰۰ مرتبہ)' ? 'ذکر شام' : cat.urdu,
            english: cat.english === 'Evening Dhikr (100x)' ? 'Evening Dhikr' : cat.english,
          };
        }
        return cat;
      });
    }

    // Merge tasks: preserve user custom tasks, edits, and hidden statuses
    if (Array.isArray(parsed.tasks) && parsed.tasks.length > 0) {
      parsed.tasks = parsed.tasks.map((existing: any) => {
        const dt = DEFAULT_TASKS.find(x => x.id === existing.id);
        // TODO(legacy-migration): Remove LEGACY_DEFAULT_HASANAT and legacy Dhikr count backfill once all localStorage states have migrated.
        const legacyVal = LEGACY_DEFAULT_HASANAT[existing.id];
        const isLegacyVal = Array.isArray(legacyVal)
          ? legacyVal.includes(existing.hasanat)
          : legacyVal !== undefined && existing.hasanat === legacyVal;
        const merged = {
          ...dt,
          ...existing,
        };

        const basePerUnit = merged.baseHasanat ?? dt?.baseHasanat;
        if (basePerUnit !== undefined) {
          const detectedCount = extractDhikrCount(merged.englishTitle || '', merged.urduTitle || '');
          const effectiveCount = detectedCount ?? merged.targetCount ?? dt?.targetCount ?? 100;
          const isUneditedHasanat =
            isLegacyVal ||
            existing.hasanat === dt?.hasanat ||
            existing.targetCount === undefined;

          return {
            ...merged,
            englishTitle: detectedCount !== null ? removeDhikrCountFromTitle(merged.englishTitle || '', false) : merged.englishTitle,
            urduTitle: detectedCount !== null ? removeDhikrCountFromTitle(merged.urduTitle || '', true) : merged.urduTitle,
            baseHasanat: basePerUnit,
            targetCount: effectiveCount,
            ...(isUneditedHasanat ? { hasanat: basePerUnit * effectiveCount } : {}),
          };
        }

        const shouldUpgradeHasanat =
          dt &&
          isLegacyVal;

        return {
          ...merged,
          ...(shouldUpgradeHasanat ? { hasanat: dt.hasanat } : {}),
        };
      });
    } else {
      parsed.tasks = DEFAULT_TASKS;
    }

    // Check for forward date rollover (ignore backward clock/timezone jumps to avoid wiping today's sheet)
    if (getDayDifference(todayStr, parsed.todayDate) > 0) {
      return performRollover(parsed, todayStr);
    }

    // Always recalculate streak dynamically from history + today's progress to ensure consistency
    const streakInfo = calculateStreakDetails(
      parsed.history || [],
      parsed.tasks || [],
      todayStr,
      parsed.streak?.highest || 0
    );
    parsed.streak = {
      current: streakInfo.currentStreak,
      highest: streakInfo.highestStreak,
      lastActiveDate: todayStr,
    };

    return parsed as MaamulatState;
  } catch (e) {
    console.error('Error reading localStorage for Maamulat:', e);
    return defaultState;
  }
}

/**
 * Rollover engine: saves previous day to history, backfills missed days if any,
 * updates dynamic streak, increments goal day, and resets daily checks.
 */
function performRollover(oldState: MaamulatState, newTodayStr: string): MaamulatState {
  const daysPassed = getDayDifference(newTodayStr, oldState.todayDate);
  if (daysPassed <= 0) {
    return oldState;
  }

  // Snapshot the old day based on active tasks
  const activeTasks = oldState.tasks.filter(t => !t.hidden);
  const completedCount = activeTasks.filter(t => t.completed).length;
  const totalCount = activeTasks.length;
  const oldMultiplier = getHasanatMultiplier(oldState.todayDate, oldState.hijriAdjustment);
  const earnedHasanat = activeTasks
    .filter(t => t.completed)
    .reduce((sum, t) => sum + t.hasanat * oldMultiplier, 0);

  const status: 'completed' | 'partial' | 'missed' =
    isCompletionQualified(completedCount, totalCount)
      ? 'completed'
      : completedCount > 0
        ? 'partial'
        : 'missed';

  // TODO(legacy-migration): Remove chillaDay/chillaMaxDays fallback once all users have migrated to goalDay/goalMaxDays.
  const currentGoalDay = oldState.goalDay ?? oldState.chillaDay ?? 1;
  const currentGoalMax = oldState.goalMaxDays ?? oldState.chillaMaxDays ?? 40;

  const oldDayRecord: DayRecord = {
    date: oldState.todayDate,
    urduDate: formatUrduDate(oldState.todayDate),
    hijriDate: formatUrduHijriDate(oldState.todayDate, oldState.hijriAdjustment ?? 0),
    goalDay: currentGoalDay,
    goalMaxDays: currentGoalMax,
    completedCount,
    totalCount,
    hasanatEarned: earnedHasanat,
    takbeerOola: oldState.takbeerOola,
    sleepTime: oldState.sleepTime,
    wakeTime: oldState.wakeTime,
    status,
    reportText: generateWhatsAppReport(oldState),
    tasks: JSON.parse(JSON.stringify(oldState.tasks)),
  };

  // Reset daily task checks for the new day
  const resetTasks = oldState.tasks.map(t => ({
    ...t,
    completed: false,
    completedAt: undefined,
  }));

  const syncWithStreak = oldState.syncGoalWithStreak === true;

  // If daysPassed > 1, backfill at most the 89 most recent missed days (history is capped at 90)
  const gapRecords: DayRecord[] = [];
  if (daysPassed > 1) {
    const startGap = Math.max(1, daysPassed - 89);
    for (let i = startGap; i < daysPassed; i++) {
      const gapDate = addDays(oldState.todayDate, i);
      const gapGoalDay = syncWithStreak
        ? (i === 1 && status === 'completed' ? currentGoalDay + 1 : 1)
        : currentGoalDay + i;
      gapRecords.push({
        date: gapDate,
        urduDate: formatUrduDate(gapDate),
        hijriDate: formatUrduHijriDate(gapDate, oldState.hijriAdjustment ?? 0),
        goalDay: gapGoalDay,
        goalMaxDays: currentGoalMax,
        completedCount: 0,
        totalCount,
        hasanatEarned: 0,
        takbeerOola: 0,
        sleepTime: '--',
        wakeTime: '--',
        status: 'missed',
        reportText: '',
        tasks: JSON.parse(JSON.stringify(resetTasks)),
      });
    }
  }

  // Combine newest dates first
  const combinedHistory = [
    ...gapRecords.reverse(),
    oldDayRecord,
    ...(oldState.history || []),
  ];

  // Deduplicate records by date
  const seenDates = new Set<string>();
  const updatedHistory: DayRecord[] = [];
  for (const r of combinedHistory) {
    if (r && r.date && !seenDates.has(r.date)) {
      seenDates.add(r.date);
      updatedHistory.push(r);
    }
  }
  const trimmedHistory = updatedHistory.slice(0, 90);

  // Dynamically calculate accurate streak
  const streakInfo = calculateStreakDetails(
    trimmedHistory,
    resetTasks,
    newTodayStr,
    oldState.streak?.highest || 0
  );

  // Goal day progresses forward if streak continues (or if streak sync is disabled);
  // resets to 1 when streak is broken and syncGoalWithStreak is enabled.
  // Intentionally uncapped above currentGoalMax (e.g. 41/40) until user resets or sets a new goal.
  const isStreakBroken = streakInfo.consecutivePastDays === 0;
  const nextGoalDay =
    syncWithStreak && isStreakBroken
      ? 1
      : currentGoalDay + (daysPassed > 0 ? daysPassed : 1);

  const newState: MaamulatState = {
    ...oldState,
    todayDate: newTodayStr,
    goalDay: nextGoalDay,
    goalMaxDays: currentGoalMax,
    streak: {
      current: streakInfo.currentStreak,
      highest: streakInfo.highestStreak,
      lastActiveDate: newTodayStr,
    },
    takbeerOola: 0,
    sleepTime: oldState.defaultSleepTime || DEFAULT_SLEEP_TIME,
    wakeTime: oldState.defaultWakeTime || DEFAULT_WAKE_TIME,
    tasks: resetTasks,
    history: trimmedHistory,
  };

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(newState));
  } catch (err) {
    console.error('Failed saving rollover to localStorage:', err);
  }

  return newState;
}

export function useMaamulat() {
  const [state, setState] = useState<MaamulatState>(getInitialState);
  const [selectedDateOverride, setSelectedDateOverride] = useState<string | null>(null);
  const [recentHasanatPop, setRecentHasanatPop] = useState<{ id: string; amount: number } | null>(null);
  const popTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const triggerHasanatPop = useCallback((id: string, amount: number) => {
    if (popTimerRef.current) {
      clearTimeout(popTimerRef.current);
    }
    setRecentHasanatPop({ id, amount });
    popTimerRef.current = setTimeout(() => {
      setRecentHasanatPop(null);
      popTimerRef.current = null;
    }, 900);
  }, []);

  useEffect(() => {
    return () => {
      if (popTimerRef.current) {
        clearTimeout(popTimerRef.current);
      }
    };
  }, []);

  // Selected date defaults to state.todayDate if no past date is selected
  const selectedDate = selectedDateOverride ?? state.todayDate;

  const setSelectedDate = useCallback((date: string) => {
    if (date === state.todayDate) {
      setSelectedDateOverride(null);
    } else {
      setSelectedDateOverride(date);
    }
  }, [state.todayDate]);

  // Persist state to localStorage on modification with dynamic streak sync
  const saveState = useCallback((updater: (prev: MaamulatState) => MaamulatState) => {
    setState(prev => {
      const nextRaw = updater(prev);
      const streakInfo = calculateStreakDetails(
        nextRaw.history || [],
        nextRaw.tasks || [],
        nextRaw.todayDate,
        nextRaw.streak?.highest || 0
      );
      const next: MaamulatState = {
        ...nextRaw,
        streak: {
          current: streakInfo.currentStreak,
          highest: streakInfo.highestStreak,
          lastActiveDate: nextRaw.todayDate,
        },
      };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch (err) {
        console.error('Failed to persist Maamulat state:', err);
      }
      return next;
    });
  }, []);

  // Periodic check for forward calendar midnight rollover while app is left open
  useEffect(() => {
    const interval = setInterval(() => {
      const currentToday = getTodayLocalDateString();
      if (getDayDifference(currentToday, state.todayDate) > 0) {
        saveState(prev => performRollover(prev, currentToday));
      }
    }, 60 * 1000); // check every minute

    return () => clearInterval(interval);
  }, [state.todayDate, saveState]);

  // Determine if viewing a past day from history
  const isViewingPastDay = selectedDate !== state.todayDate;

  // Selected Day Record (if viewing a past day)
  const selectedDayRecord = useMemo(() => {
    if (!isViewingPastDay) return null;
    return (state.history || []).find(r => r.date === selectedDate) || null;
  }, [isViewingPastDay, state.history, selectedDate]);

  // Active tasks for the selected date
  const activeTasks: MaamulatTask[] = useMemo(() => {
    if (!isViewingPastDay || !selectedDayRecord) {
      return state.tasks;
    }
    // If the record has stored tasks snapshot, use it
    if (selectedDayRecord.tasks && selectedDayRecord.tasks.length > 0) {
      return selectedDayRecord.tasks;
    }
    // Fallback: use current tasks template
    return state.tasks;
  }, [isViewingPastDay, selectedDayRecord, state.tasks]);

  // Active Takbeer-e-Oola for the selected date
  const activeTakbeerOola = isViewingPastDay && selectedDayRecord
    ? selectedDayRecord.takbeerOola
    : state.takbeerOola;

  // Active Sleep Time
  const activeSleepTime = isViewingPastDay && selectedDayRecord
    ? selectedDayRecord.sleepTime
    : state.sleepTime;

  // Active Wake Time
  const activeWakeTime = isViewingPastDay && selectedDayRecord
    ? selectedDayRecord.wakeTime
    : state.wakeTime;

  // Active Goal Day
  const activeGoalDay = isViewingPastDay && selectedDayRecord
    ? (selectedDayRecord.goalDay ?? state.goalDay ?? 1)
    : (state.goalDay ?? 1);

  // Active Goal Max Days
  const activeGoalMaxDays = isViewingPastDay && selectedDayRecord
    ? (selectedDayRecord.goalMaxDays ?? state.goalMaxDays ?? 40)
    : (state.goalMaxDays ?? 40);

  // Active Urdu Date
  const activeUrduDate = isViewingPastDay && selectedDayRecord
    ? (selectedDayRecord.urduDate || formatUrduDate(selectedDayRecord.date))
    : formatUrduDate(state.todayDate);

  // Toggle a task (handles both Today and editing any past day in history!)
  const toggleTask = useCallback((taskId: string) => {
    if (!isViewingPastDay) {
      // Compute side effects outside the setState updater so StrictMode doesn't double-fire them
      const currentTask = state.tasks.find(t => t.id === taskId);
      if (currentTask && !currentTask.completed) {
        const multiplier = getHasanatMultiplier(state.todayDate, state.hijriAdjustment);
        triggerHasanatPop(taskId, currentTask.hasanat * multiplier);
        const visibleTasks = state.tasks.filter(t => !t.hidden);
        const willCompleteAll =
          visibleTasks.length > 0 &&
          visibleTasks.every(t => (t.id === taskId ? true : t.completed));
        if (willCompleteAll) {
          try {
            confetti({
              particleCount: 50,
              spread: 60,
              origin: { y: 0.7 },
              colors: ['#2D5A43', '#C59438', '#E3EDE7']
            });
          } catch {}
        }
      }

      // Normal Today toggle
      saveState(prev => {
        const task = prev.tasks.find(t => t.id === taskId);
        if (!task) return prev;

        const isNowCompleted = !task.completed;
        const multiplier = getHasanatMultiplier(prev.todayDate, prev.hijriAdjustment);
        const effectiveHasanat = task.hasanat * multiplier;
        const hasanatDelta = isNowCompleted ? effectiveHasanat : -effectiveHasanat;

        const updatedTasks = prev.tasks.map(t =>
          t.id === taskId
            ? {
                ...t,
                completed: isNowCompleted,
                completedAt: isNowCompleted ? new Date().toISOString() : undefined,
              }
            : t
        );

        return {
          ...prev,
          totalHasanat: Math.max(0, prev.totalHasanat + hasanatDelta),
          tasks: updatedTasks,
        };
      });
    } else {
      const currentRecPreview = (state.history || []).find(r => r.date === selectedDate);
      const previewTasks =
        currentRecPreview?.tasks && currentRecPreview.tasks.length > 0
          ? currentRecPreview.tasks
          : state.tasks;
      const previewTarget = previewTasks.find(t => t.id === taskId);
      if (currentRecPreview && previewTarget && !previewTarget.completed) {
        const multiplier = getHasanatMultiplier(currentRecPreview.date, state.hijriAdjustment);
        triggerHasanatPop(taskId, previewTarget.hasanat * multiplier);
      }

      // Editing a past day's record!
      saveState(prev => {
        const historyCopy = [...(prev.history || [])];
        const recordIndex = historyCopy.findIndex(r => r.date === selectedDate);
        if (recordIndex === -1) return prev;

        const currentRec = historyCopy[recordIndex];
        const dayTasks: MaamulatTask[] = currentRec.tasks && currentRec.tasks.length > 0
          ? JSON.parse(JSON.stringify(currentRec.tasks))
          : JSON.parse(JSON.stringify(prev.tasks));

        const targetTask = dayTasks.find(t => t.id === taskId);
        if (!targetTask) return prev;

        const isNowCompleted = !targetTask.completed;
        const multiplier = getHasanatMultiplier(currentRec.date, prev.hijriAdjustment);
        const effectiveHasanat = targetTask.hasanat * multiplier;
        const hasanatDelta = isNowCompleted ? effectiveHasanat : -effectiveHasanat;

        targetTask.completed = isNowCompleted;
        targetTask.completedAt = isNowCompleted ? new Date().toISOString() : undefined;

        // Recalculate metrics for that day
        const activeT = dayTasks.filter(t => !t.hidden);
        const completedCount = activeT.filter(t => t.completed).length;
        const totalCount = activeT.length;
        const earnedHasanat = activeT.filter(t => t.completed).reduce((sum, t) => sum + t.hasanat * multiplier, 0);
        const status: 'completed' | 'partial' | 'missed' =
          isCompletionQualified(completedCount, totalCount) ? 'completed' : completedCount > 0 ? 'partial' : 'missed';

        // Synthesize state to regenerate updated WhatsApp report text
        const mockState: MaamulatState = {
          ...prev,
          todayDate: currentRec.date,
          goalDay: currentRec.goalDay,
          goalMaxDays: currentRec.goalMaxDays,
          takbeerOola: currentRec.takbeerOola,
          sleepTime: currentRec.sleepTime,
          wakeTime: currentRec.wakeTime,
          tasks: dayTasks,
        };

        const updatedRecord: DayRecord = {
          ...currentRec,
          tasks: dayTasks,
          completedCount,
          totalCount,
          hasanatEarned: earnedHasanat,
          status,
          reportText: generateWhatsAppReport(mockState),
        };

        historyCopy[recordIndex] = updatedRecord;

        // Check if editing this past day broke or restored the consecutive streak
        const updatedStreakInfo = calculateStreakDetails(
          historyCopy,
          prev.tasks || [],
          prev.todayDate,
          prev.streak?.highest || 0
        );

        let updatedGoalDay = prev.goalDay;
        if (prev.syncGoalWithStreak === true) {
          if (updatedStreakInfo.consecutivePastDays === 0) {
            // Streak is broken as of yesterday -> reset goal back to Day 1
            updatedGoalDay = 1;
          } else {
            // Keep goal day synced with consecutive streak days + today
            updatedGoalDay = updatedStreakInfo.consecutivePastDays + 1;
          }
        }

        return {
          ...prev,
          goalDay: updatedGoalDay,
          totalHasanat: Math.max(0, prev.totalHasanat + hasanatDelta),
          history: historyCopy,
        };
      });
    }
  }, [isViewingPastDay, selectedDate, saveState, state.tasks, state.todayDate, state.hijriAdjustment, state.history, triggerHasanatPop]);

  // Adjust Takbeer-e-Oola counter (0 to 5)
  const adjustTakbeerOola = useCallback((delta: number) => {
    if (!isViewingPastDay) {
      saveState(prev => ({
        ...prev,
        takbeerOola: Math.min(5, Math.max(0, prev.takbeerOola + delta)),
      }));
    } else {
      saveState(prev => {
        const historyCopy = [...(prev.history || [])];
        const recordIndex = historyCopy.findIndex(r => r.date === selectedDate);
        if (recordIndex === -1) return prev;

        const currentRec = historyCopy[recordIndex];
        const newTakbeer = Math.min(5, Math.max(0, currentRec.takbeerOola + delta));

        const mockState: MaamulatState = {
          ...prev,
          todayDate: currentRec.date,
          goalDay: currentRec.goalDay,
          goalMaxDays: currentRec.goalMaxDays,
          takbeerOola: newTakbeer,
          sleepTime: currentRec.sleepTime,
          wakeTime: currentRec.wakeTime,
          tasks: currentRec.tasks || prev.tasks,
        };

        historyCopy[recordIndex] = {
          ...currentRec,
          takbeerOola: newTakbeer,
          reportText: generateWhatsAppReport(mockState),
        };

        return {
          ...prev,
          history: historyCopy,
        };
      });
    }
  }, [isViewingPastDay, selectedDate, saveState]);

  // Sleep time change
  const setSleepTime = useCallback((time: string) => {
    if (!isViewingPastDay) {
      saveState(prev => ({ ...prev, sleepTime: time }));
    } else {
      saveState(prev => {
        const historyCopy = [...(prev.history || [])];
        const recordIndex = historyCopy.findIndex(r => r.date === selectedDate);
        if (recordIndex === -1) return prev;

        const currentRec = historyCopy[recordIndex];
        const mockState: MaamulatState = {
          ...prev,
          todayDate: currentRec.date,
          goalDay: currentRec.goalDay,
          goalMaxDays: currentRec.goalMaxDays,
          takbeerOola: currentRec.takbeerOola,
          sleepTime: time,
          wakeTime: currentRec.wakeTime,
          tasks: currentRec.tasks || prev.tasks,
        };

        historyCopy[recordIndex] = {
          ...currentRec,
          sleepTime: time,
          reportText: generateWhatsAppReport(mockState),
        };

        return {
          ...prev,
          history: historyCopy,
        };
      });
    }
  }, [isViewingPastDay, selectedDate, saveState]);

  // Wake time change
  const setWakeTime = useCallback((time: string) => {
    if (!isViewingPastDay) {
      saveState(prev => ({ ...prev, wakeTime: time }));
    } else {
      saveState(prev => {
        const historyCopy = [...(prev.history || [])];
        const recordIndex = historyCopy.findIndex(r => r.date === selectedDate);
        if (recordIndex === -1) return prev;

        const currentRec = historyCopy[recordIndex];
        const mockState: MaamulatState = {
          ...prev,
          todayDate: currentRec.date,
          goalDay: currentRec.goalDay,
          goalMaxDays: currentRec.goalMaxDays,
          takbeerOola: currentRec.takbeerOola,
          sleepTime: currentRec.sleepTime,
          wakeTime: time,
          tasks: currentRec.tasks || prev.tasks,
        };

        historyCopy[recordIndex] = {
          ...currentRec,
          wakeTime: time,
          reportText: generateWhatsAppReport(mockState),
        };

        return {
          ...prev,
          history: historyCopy,
        };
      });
    }
  }, [isViewingPastDay, selectedDate, saveState]);

  // Goal current day manual adjustment (uncapped above goalMaxDays to allow 41/40 overflow)
  const setGoalCurrentDay = useCallback((day: number) => {
    saveState(prev => ({
      ...prev,
      goalDay: Math.max(1, day),
    }));
  }, [saveState]);

  // Goal target duration adjustment (e.g., 7, 21, 40, 100 days)
  const setGoalTargetDays = useCallback((target: number) => {
    saveState(prev => {
      const sanitized = Math.max(1, Math.min(365, target));
      return {
        ...prev,
        goalMaxDays: sanitized,
      };
    });
  }, [saveState]);

  // Toggle whether breaking the streak resets goalDay back to 1
  const setSyncGoalWithStreak = useCallback((sync: boolean) => {
    saveState(prev => {
      if (!sync) {
        return {
          ...prev,
          syncGoalWithStreak: false,
        };
      }
      const streakInfo = calculateStreakDetails(
        prev.history || [],
        prev.tasks || [],
        prev.todayDate,
        prev.streak?.highest || 0
      );
      return {
        ...prev,
        syncGoalWithStreak: true,
        goalDay: streakInfo.consecutivePastDays + 1,
      };
    });
  }, [saveState]);

  // Murrabi contact change
  const setMurrabiContact = useCallback((contact: string) => {
    saveState(prev => ({
      ...prev,
      murrabiContact: contact.trim() || undefined,
    }));
  }, [saveState]);

  // Hijri date manual offset adjustment (-3 to +3 days)
  const setHijriAdjustment = useCallback((adjustment: number) => {
    const clamped = Math.max(-3, Math.min(3, Math.round(adjustment)));
    saveState(prev => ({
      ...prev,
      hijriAdjustment: clamped,
    }));
  }, [saveState]);

  // Simulating next day (for testing & verification)
  const simulateNextDay = useCallback(() => {
    saveState(prev => {
      const [y, m, d] = prev.todayDate.split('-').map(Number);
      const nextDate = new Date(y, m - 1, d);
      nextDate.setDate(nextDate.getDate() + 1);
      const nextDateStr = `${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(2, '0')}-${String(nextDate.getDate()).padStart(2, '0')}`;
      const nextState = performRollover(prev, nextDateStr);
      setSelectedDateOverride(null);
      return nextState;
    });
  }, [saveState]);

  // Restore state from a valid backup
  const restoreBackup = useCallback((backupState: MaamulatState) => {
    const todayStr = getTodayLocalDateString();
    let sanitized: MaamulatState = { ...backupState };

    // Validate tasks
    if (!Array.isArray(sanitized.tasks) || sanitized.tasks.length === 0) {
      throw new Error('Invalid backup: Missing tasks list.');
    }

    // Default categories if missing
    if (!Array.isArray(sanitized.categories) || sanitized.categories.length === 0) {
      sanitized.categories = DEFAULT_CATEGORIES;
    }

    // Merge tasks with defaults and strip unsafe linkUrl protocols from untrusted backups
    const sanitizeTask = (existing: any) => {
      const dt = DEFAULT_TASKS.find(x => x.id === existing.id);
      const merged = { ...dt, ...existing };
      if (merged.linkUrl !== undefined && !isSafeHttpUrl(merged.linkUrl)) {
        delete merged.linkUrl;
      }
      return merged;
    };
    sanitized.tasks = sanitized.tasks.map(sanitizeTask);

    // Ensure version and fields
    sanitized.version = 2;
    sanitized.history = Array.isArray(sanitized.history)
      ? sanitized.history.map((rec: DayRecord) =>
          rec && Array.isArray(rec.tasks) ? { ...rec, tasks: rec.tasks.map(sanitizeTask) } : rec
        )
      : [];
    // TODO(legacy-migration): Remove chillaDay/chillaMaxDays backup fallback once legacy backups are no longer supported.
    sanitized.goalDay = sanitized.goalDay ?? sanitized.chillaDay ?? 1;
    sanitized.goalMaxDays = sanitized.goalMaxDays ?? sanitized.chillaMaxDays ?? 40;
    sanitized.totalHasanat = typeof sanitized.totalHasanat === 'number' ? sanitized.totalHasanat : 0;
    sanitized.takbeerOola = typeof sanitized.takbeerOola === 'number' ? sanitized.takbeerOola : 0;
    sanitized.defaultSleepTime = sanitized.defaultSleepTime || DEFAULT_SLEEP_TIME;
    sanitized.defaultWakeTime = sanitized.defaultWakeTime || DEFAULT_WAKE_TIME;
    sanitized.showSleepWakeCard = sanitized.showSleepWakeCard !== false;
    sanitized.sleepTime = sanitized.sleepTime || sanitized.defaultSleepTime;
    sanitized.wakeTime = sanitized.wakeTime || sanitized.defaultWakeTime;
    sanitized.hijriAdjustment = typeof sanitized.hijriAdjustment === 'number' ? sanitized.hijriAdjustment : 0;

    // Only roll forward if backup is from a past date (do not wipe tasks for future-dated/timezone-ahead backups)
    if (sanitized.todayDate && getDayDifference(todayStr, sanitized.todayDate) > 0) {
      sanitized = performRollover(sanitized, todayStr);
    } else {
      sanitized.todayDate = todayStr;
    }

    // Recalculate streak
    const streakInfo = calculateStreakDetails(
      sanitized.history || [],
      sanitized.tasks || [],
      todayStr,
      sanitized.streak?.highest || 0
    );
    sanitized.streak = {
      current: streakInfo.currentStreak,
      highest: streakInfo.highestStreak,
      lastActiveDate: todayStr,
    };

    saveState(() => sanitized);
    setSelectedDateOverride(null);
    return true;
  }, [saveState]);

  // Update customizable task measure (e.g. Tilawat portion) and recalculate Hasanat dynamically
  const updateTaskMeasure = useCallback((taskId: string, measure: string) => {
    saveState(prev => {
      const multiplier = getHasanatMultiplier(prev.todayDate, prev.hijriAdjustment);
      let hasanatDelta = 0;

      const updatedTasks = prev.tasks.map(t => {
        if (t.id === taskId) {
          const cleanMeasure = measure.trim() || 'ایک پاؤ';
          const newHasanat = estimateTilawatHasanat(cleanMeasure);
          if (t.completed) {
            hasanatDelta += (newHasanat - t.hasanat) * multiplier;
          }
          return {
            ...t,
            customMeasure: cleanMeasure,
            urduTitle: `تلاوت ( ${cleanMeasure} )`,
            englishTitle: `Tilawat (${cleanMeasure})`,
            hasanat: newHasanat,
          };
        }
        return t;
      });

      return {
        ...prev,
        totalHasanat: Math.max(0, prev.totalHasanat + hasanatDelta),
        tasks: updatedTasks,
      };
    });
  }, [saveState]);

  // Update categories, tasks, and optional Sleep & Wake defaults (from customizer screen)
  const updateCategoriesAndTasks = useCallback((
    newCategories: CategoryConfig[],
    newTasks: MaamulatTask[],
    sleepWake?: { enabled: boolean; defaultSleepTime: string; defaultWakeTime: string }
  ) => {
    saveState(prev => {
      if (!sleepWake) {
        return { ...prev, categories: newCategories, tasks: newTasks };
      }
      const prevDefaultSleep = prev.defaultSleepTime || DEFAULT_SLEEP_TIME;
      const prevDefaultWake = prev.defaultWakeTime || DEFAULT_WAKE_TIME;
      return {
        ...prev,
        categories: newCategories,
        tasks: newTasks,
        showSleepWakeCard: sleepWake.enabled,
        defaultSleepTime: sleepWake.defaultSleepTime,
        defaultWakeTime: sleepWake.defaultWakeTime,
        // Reflect new defaults immediately today if user hasn't picked a custom time yet
        sleepTime: prev.sleepTime === prevDefaultSleep ? sleepWake.defaultSleepTime : prev.sleepTime,
        wakeTime: prev.wakeTime === prevDefaultWake ? sleepWake.defaultWakeTime : prev.wakeTime,
      };
    });
  }, [saveState]);

  // Reset categories, tasks, and Sleep & Wake settings to original defaults
  const resetCategoriesAndTasksToDefault = useCallback(() => {
    saveState(prev => {
      const prevDefaultSleep = prev.defaultSleepTime || DEFAULT_SLEEP_TIME;
      const prevDefaultWake = prev.defaultWakeTime || DEFAULT_WAKE_TIME;
      return {
        ...prev,
        categories: DEFAULT_CATEGORIES,
        showSleepWakeCard: true,
        defaultSleepTime: DEFAULT_SLEEP_TIME,
        defaultWakeTime: DEFAULT_WAKE_TIME,
        sleepTime: prev.sleepTime === prevDefaultSleep ? DEFAULT_SLEEP_TIME : prev.sleepTime,
        wakeTime: prev.wakeTime === prevDefaultWake ? DEFAULT_WAKE_TIME : prev.wakeTime,
        tasks: DEFAULT_TASKS.map(dt => {
          const existing = prev.tasks.find(t => t.id === dt.id);
          return {
            ...dt,
            completed: existing ? existing.completed : false,
            completedAt: existing ? existing.completedAt : undefined,
          };
        }),
      };
    });
  }, [saveState]);

  // Reset today's state
  const resetToday = useCallback(() => {
    saveState(prev => ({
      ...prev,
      takbeerOola: 0,
      sleepTime: prev.defaultSleepTime || DEFAULT_SLEEP_TIME,
      wakeTime: prev.defaultWakeTime || DEFAULT_WAKE_TIME,
      tasks: prev.tasks.map(t => ({ ...t, completed: false, completedAt: undefined })),
    }));
  }, [saveState]);

  // Calculated metrics for active viewing date
  const activeNonHiddenTasks = activeTasks.filter(t => !t.hidden);
  const completedTasksCount = activeNonHiddenTasks.filter(t => t.completed).length;
  const totalTasksCount = activeNonHiddenTasks.length;
  const hasanatMultiplier = getHasanatMultiplier(selectedDate, state.hijriAdjustment);
  const isRamadan = hasanatMultiplier > 1;
  const todayEarnedHasanat = activeNonHiddenTasks
    .filter(t => t.completed)
    .reduce((sum, t) => sum + t.hasanat * hasanatMultiplier, 0);
  const completionPercentage = totalTasksCount > 0
    ? Math.round((completedTasksCount / totalTasksCount) * 100)
    : 0;

  // Active synthesized state (used for Murrabi WhatsApp reports and preview)
  const activeState: MaamulatState = useMemo(() => {
    return {
      ...state,
      todayDate: selectedDate,
      goalDay: activeGoalDay,
      goalMaxDays: activeGoalMaxDays,
      takbeerOola: activeTakbeerOola,
      sleepTime: activeSleepTime,
      wakeTime: activeWakeTime,
      tasks: activeTasks,
    };
  }, [
    state,
    selectedDate,
    activeGoalDay,
    activeGoalMaxDays,
    activeTakbeerOola,
    activeSleepTime,
    activeWakeTime,
    activeTasks,
  ]);

  // Dynamically computed streak metrics
  const streakDetails = useMemo(() => {
    return calculateStreakDetails(
      state.history || [],
      state.tasks || [],
      state.todayDate,
      state.streak?.highest || 0
    );
  }, [state.history, state.tasks, state.todayDate, state.streak?.highest]);

  return {
    state,
    selectedDate,
    setSelectedDate,
    isViewingPastDay,
    activeDate: selectedDate,
    activeUrduDate,
    activeGoalDay,
    activeGoalMaxDays,
    activeTasks,
    activeSleepTime,
    activeWakeTime,
    activeTakbeerOola,
    activeState,
    completedTasksCount,
    totalTasksCount,
    todayEarnedHasanat,
    hasanatMultiplier,
    isRamadan,
    completionPercentage,
    recentHasanatPop,
    streakDetails,
    toggleTask,
    updateTaskMeasure,
    updateCategoriesAndTasks,
    resetCategoriesAndTasksToDefault,
    adjustTakbeerOola,
    setSleepTime,
    setWakeTime,
    setGoalCurrentDay,
    setGoalTargetDays,
    setSyncGoalWithStreak,
    setMurrabiContact,
    setHijriAdjustment,
    simulateNextDay,
    restoreBackup,
    resetToday,
  };
}
