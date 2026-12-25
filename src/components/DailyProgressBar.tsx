import React from 'react';
import { Award, Sparkles } from 'lucide-react';
import { getStreakPassTarget } from '../constants';
import { formatHasanat } from '../utils/formatUtils';

interface DailyProgressBarProps {
  completedCount: number;
  totalCount: number;
  percentage: number;
  todayHasanat: number;
  dateLabel?: string;
  isViewingPastDay?: boolean;
  isRamadan?: boolean;
  hasanatMultiplier?: number;
}

export const DailyProgressBar: React.FC<DailyProgressBarProps> = ({
  completedCount,
  totalCount,
  percentage,
  todayHasanat,
  dateLabel,
  isViewingPastDay,
  isRamadan = false,
  hasanatMultiplier = 1,
}) => {
  const isAllComplete = completedCount === totalCount && totalCount > 0;
  const passTarget = getStreakPassTarget(totalCount);
  const isPassed = totalCount > 0 && completedCount >= passTarget;

  const titleEnglish = isViewingPastDay && dateLabel
    ? `${dateLabel}'s Progress`
    : "Today's Progress";

  // const titleUrdu = isViewingPastDay && dateLabel
  //   ? `${dateLabel} کی پیشرفت`
  //   : "آج کی پیشرفت";

  return (
    <div className="rounded-2xl p-4 bg-white dark:bg-ink-800 border border-paper-300 dark:border-ink-700/80 shadow-soft-sm my-3 space-y-2.5 animate-section-enter card-hover" style={{ animationDelay: '60ms' }}>
      <div className="flex items-baseline justify-between">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-ink-500 dark:text-ink-400">
            {titleEnglish}
          </span>
          <div className="flex items-baseline gap-2 mt-0.5">
            <span className="text-lg font-bold text-ink-900 dark:text-white">
              {completedCount} <span className="text-xs font-normal text-ink-500">of</span> {totalCount}
            </span>
            <span className="text-xs font-semibold text-sage-600 dark:text-sage-400">
              ({percentage}%)
            </span>
          </div>
          <div className="mt-1">
            {isPassed ? (
              <span className="text-[11px] font-medium text-sage-600 dark:text-sage-400 flex items-center gap-1">
                <span>✓</span> Goal Passed
              </span>
            ) : (
              <span className="text-[11px] text-ink-500 dark:text-ink-400">
                <span className="font-semibold text-amberGold-600 dark:text-amberGold-400">{Math.max(0, passTarget - completedCount)} more</span> to qualify streak
              </span>
            )}
          </div>
        </div>

        <div className="text-right">
          <div className="flex items-center justify-end gap-1">
            {isRamadan && (
              <span
                title={`Ramadan X${hasanatMultiplier} Hasanat Boost`}
                className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amberGold-100 dark:bg-amberGold-950/60 text-amberGold-700 dark:text-amberGold-300"
              >
                🌙 x{hasanatMultiplier}
              </span>
            )}
            <span className="text-[11px] font-medium text-ink-500 dark:text-ink-400">
              {isViewingPastDay && dateLabel ? `Earned (${dateLabel})` : 'Earned Today'}
            </span>
          </div>
          <p
            title={`+${todayHasanat.toLocaleString()} Hasanat`}
            className="text-sm font-bold text-amberGold-600 dark:text-amberGold-400 inline-flex items-center justify-end gap-1 tabular-nums"
          >
            <span>+{formatHasanat(todayHasanat)}</span>
            <Sparkles className="w-3.5 h-3.5 text-amberGold-500 dark:text-amberGold-400" />
          </p>
        </div>
      </div>

      {/* Progress Track */}
      <div className="w-full bg-paper-200 dark:bg-ink-700/80 rounded-full h-2.5 overflow-hidden p-0.5 relative">
        <div
          className="w-full h-full rounded-full transition-[clip-path] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] bg-gradient-to-r from-sage-500 via-amberGold-500 to-emerald-500"
          style={{ clipPath: `inset(0 ${Math.max(0, 100 - percentage)}% 0 0 round 9999px)` }}
        />
      </div>

      {/* Understated celebratory message if complete */}
      {isAllComplete && (
        <div className="rounded-xl p-2.5 bg-sage-50 dark:bg-sage-950/40 border border-sage-200 dark:border-sage-800/80 flex items-center gap-2.5 text-xs text-sage-900 dark:text-sage-200 animate-fadeIn">
          <Award className="w-4 h-4 text-amberGold-600 flex-shrink-0" />
          <div className="leading-snug">
            <span className="font-bold">
              <span className="arabic-text">ما شاء الله تبارك الله</span> · Alhamdulillah!
            </span>
            <p className="text-[11px] text-sage-700 dark:text-sage-300">
              All {totalCount} daily Maamulat completed. May Allah accept your devotion and bless your time.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
