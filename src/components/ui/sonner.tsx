import React from 'react';
import { Toaster as Sonner, type ToasterProps } from 'sonner';
import { CheckCircle2, AlertCircle, Info, AlertTriangle, Loader2, X } from 'lucide-react';

interface AppToasterProps extends ToasterProps {
  isDark?: boolean;
}

export const Toaster: React.FC<AppToasterProps> = ({ isDark = false, icons, style, ...props }) => (
  <Sonner
    theme={isDark ? 'dark' : 'light'}
    position="bottom-right"
    closeButton
    {...props}
    icons={{
      success: <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />,
      error: <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400" />,
      info: <Info className="w-4 h-4 text-sage-600 dark:text-sage-400" />,
      warning: <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />,
      loading: <Loader2 className="w-4 h-4 animate-spin text-ink-500 dark:text-ink-400" />,
      close: <X className="w-3.5 h-3.5" />,
      ...icons
    }}
    style={
      {
        fontFamily: 'var(--app-font-sans)',
        '--border-radius': '0.75rem',
        '--normal-bg': isDark ? '#1B201E' : '#FFFFFF',
        '--normal-text': isDark ? '#EFF3F1' : '#151917',
        '--normal-border': isDark ? '#2A312E' : '#E4DFD2',
        ...style
      } as React.CSSProperties
    }
  />
);
