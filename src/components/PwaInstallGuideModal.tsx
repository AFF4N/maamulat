import React, { useState, useEffect } from 'react';
import {
  Smartphone,
  Download,
  WifiOff,
  BellRing,
  CheckCircle2,
  ExternalLink,
} from 'lucide-react';
import { useModalTransition } from '../hooks/useModalTransition';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

// Capture beforeinstallprompt globally if fired before modal mounts
let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e as BeforeInstallPromptEvent;
  });
}

interface PwaInstallGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  isPushSupported?: boolean;
}

export const PwaInstallGuideModal: React.FC<PwaInstallGuideModalProps> = ({
  isOpen,
  onClose,
  isPushSupported = true,
}) => {
  const [activeTab, setActiveTab] = useState<'ios' | 'android'>(() => {
    if (typeof navigator !== 'undefined') {
      const ua = navigator.userAgent || '';
      if (/iPad|iPhone|iPod/i.test(ua)) return 'ios';
    }
    return 'android';
  });

  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => deferredInstallPrompt
  );
  const [isStandalone] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true
    );
  });

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      deferredInstallPrompt = e as BeforeInstallPromptEvent;
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const { shouldRender, isClosing } = useModalTransition(isOpen);

  if (!shouldRender) return null;

  const handleNativeInstall = async () => {
    if (!installPrompt) return;
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        deferredInstallPrompt = null;
        setInstallPrompt(null);
        onClose();
      }
    } catch (err) {
      console.error('Install prompt error:', err);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="App Installation & Offline Notifications Guide"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className={`fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 overscroll-none ${isClosing ? 'animate-backdrop-out pointer-events-none' : 'animate-backdrop'}`}
    >
      <div className={`relative bg-paper-50 dark:bg-ink-850 rounded-3xl max-w-md w-full max-h-[86dvh] flex flex-col border border-paper-300/90 dark:border-ink-700/80 shadow-2xl overflow-hidden ${isClosing ? 'animate-modal-out' : 'animate-modal-in'}`}>
        {/* Subtle floating close button */}
        <button
          type="button"
          onClick={onClose}
          className="absolute top-3.5 right-3.5 z-10 w-8 h-8 rounded-full flex items-center justify-center text-ink-400 hover:text-ink-800 dark:hover:text-white hover:bg-paper-200/70 dark:hover:bg-ink-700/70 transition-colors text-sm"
          aria-label="Close modal"
        >
          ✕
        </button>

        {/* Welcoming Announcement Header */}
        <div className="px-6 pt-6 pb-4 text-center flex-shrink-0">
          <div className="mx-auto mb-3 w-12 h-12 rounded-2xl bg-sage-100/90 dark:bg-sage-950/70 border border-sage-200 dark:border-sage-800/80 flex items-center justify-center text-sage-700 dark:text-sage-300 shadow-soft-sm">
            <Smartphone className="w-5 h-5" />
          </div>

          <h4 className="text-xl sm:text-2xl font-bold tracking-tight text-ink-900 dark:text-white leading-snug">
            Install Maamulat
          </h4>
          <p className="arabic-text text-sm sm:text-base font-medium text-sage-700 dark:text-sage-300 mt-1">
            معمولات کو اپنی ہوم اسکرین پر شامل کریں
          </p>

          {isPushSupported ? (
            <div className="mt-3 flex items-center justify-center flex-wrap gap-x-4 gap-y-1 text-xs text-ink-500 dark:text-ink-400">
              <span className="inline-flex items-center gap-1.5">
                <WifiOff className="w-3.5 h-3.5 text-sage-600 dark:text-sage-400" />
                Works offline
              </span>
              <span className="inline-flex items-center gap-1.5">
                <BellRing className="w-3.5 h-3.5 text-amberGold-600 dark:text-amberGold-400" />
                Daily reminders
              </span>
            </div>
          ) : (
            <p className="mt-3 px-3 py-2 rounded-xl bg-amber-50/90 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 text-[11px] text-amber-900 dark:text-amber-200 leading-relaxed">
              Add Maamulat to your Home Screen first to enable push notifications and offline mode.
            </p>
          )}
        </div>

        {/* Scrollable Minimal Steps */}
        <div
          style={{ WebkitOverflowScrolling: 'touch' }}
          className="overflow-y-auto overscroll-contain will-change-scroll flex-1 px-6 pb-4 space-y-4 text-xs text-ink-700 dark:text-ink-300"
        >
          {/* Direct 1-Tap Install CTA on supported browsers */}
          {installPrompt && !isStandalone && (
            <button
              type="button"
              onClick={handleNativeInstall}
              className="w-full py-2.5 px-4 rounded-2xl bg-sage-600 hover:bg-sage-700 text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-soft-sm tap-bounce transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>Install App Now</span>
            </button>
          )}

          {/* Minimal Platform Switcher */}
          <div className="flex items-center bg-paper-200/70 dark:bg-ink-900/80 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveTab('ios')}
              className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition-all ${activeTab === 'ios'
                ? 'bg-white dark:bg-ink-750 text-ink-900 dark:text-white shadow-soft-sm'
                : 'text-ink-500 hover:text-ink-800 dark:hover:text-ink-200'
                }`}
            >
              iPhone (Safari)
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('android')}
              className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition-all ${activeTab === 'android'
                ? 'bg-white dark:bg-ink-750 text-ink-900 dark:text-white shadow-soft-sm'
                : 'text-ink-500 hover:text-ink-800 dark:hover:text-ink-200'
                }`}
            >
              Android (Chrome)
            </button>
          </div>

          {activeTab === 'ios' ? (
            <div className="space-y-4 animate-fadeIn">
              <p className="flex items-center gap-2 text-[11px] text-ink-500 dark:text-ink-400 px-0.5">
                <ExternalLink className="w-3.5 h-3.5 text-sage-600 dark:text-sage-400 shrink-0" />
                <span>
                  Open this page in <strong className="text-ink-700 dark:text-ink-200">Safari</strong> if you opened it inside WhatsApp.
                </span>
              </p>

              <div className="space-y-2">
                <div className="flex items-center gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-sage-600/15 dark:bg-sage-500/20 text-sage-700 dark:text-sage-300 text-[11px] font-bold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <span className="font-medium text-ink-900 dark:text-white">
                    Tap the <strong>Share</strong> icon at the bottom
                  </span>
                </div>
                <img
                  src="/pwa-guide/ios-step-1.svg"
                  alt="iOS Safari Step 1: Tap the Share icon at the bottom toolbar"
                  className="w-full rounded-2xl border border-paper-200 dark:border-ink-700/80"
                  decoding="async"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-sage-600/15 dark:bg-sage-500/20 text-sage-700 dark:text-sage-300 text-[11px] font-bold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <span className="font-medium text-ink-900 dark:text-white">
                    Tap <strong>Add to Home Screen</strong>, then <strong>Add</strong>
                  </span>
                </div>
                <img
                  src="/pwa-guide/ios-step-2.svg"
                  alt="iOS Safari Step 2: Tap Add to Home Screen in the Share menu"
                  className="w-full rounded-2xl border border-paper-200 dark:border-ink-700/80"
                  decoding="async"
                />
              </div>

              <p className="flex items-start gap-2 text-[11px] text-ink-500 dark:text-ink-400 pt-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-sage-600 dark:text-sage-400 shrink-0 mt-0.5" />
                <span>
                  Open <strong className="text-ink-700 dark:text-ink-200">معمولات</strong> from your Home Screen and enable <strong className="text-ink-700 dark:text-ink-200">Daily Reminders</strong> in Menu.
                </span>
              </p>
            </div>
          ) : (
            <div className="space-y-4 animate-fadeIn">
              <div className="space-y-2">
                <div className="flex items-center gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-sage-600/15 dark:bg-sage-500/20 text-sage-700 dark:text-sage-300 text-[11px] font-bold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <span className="font-medium text-ink-900 dark:text-white">
                    Tap the <strong>⋮ menu</strong> in the top-right
                  </span>
                </div>
                <img
                  src="/pwa-guide/android-step-1.svg"
                  alt="Android Chrome Step 1: Tap the three-dot menu icon in the top-right corner"
                  className="w-full rounded-2xl border border-paper-200 dark:border-ink-700/80"
                  decoding="async"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-sage-600/15 dark:bg-sage-500/20 text-sage-700 dark:text-sage-300 text-[11px] font-bold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <span className="font-medium text-ink-900 dark:text-white">
                    Tap <strong>Install app</strong> (or <strong>Add to Home screen</strong>)
                  </span>
                </div>
                <img
                  src="/pwa-guide/android-step-2.svg"
                  alt="Android Chrome Step 2: Tap Install app or Add to Home screen from the menu"
                  className="w-full rounded-2xl border border-paper-200 dark:border-ink-700/80"
                  decoding="async"
                />
              </div>

              <p className="flex items-start gap-2 text-[11px] text-ink-500 dark:text-ink-400 pt-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-sage-600 dark:text-sage-400 shrink-0 mt-0.5" />
                <span>
                  Open <strong className="text-ink-700 dark:text-ink-200">معمولات</strong> from your Home Screen and enable <strong className="text-ink-700 dark:text-ink-200">Daily Reminders</strong> in Menu.
                </span>
              </p>
            </div>
          )}
        </div>

        {/* Clean Footer Action */}
        <div className="px-6 py-4 border-t border-paper-200/80 dark:border-ink-800 flex-shrink-0 bg-paper-50/90 dark:bg-ink-850/90">
          <button
            type="button"
            onClick={onClose}
            className={`w-full py-2.5 rounded-2xl text-xs sm:text-sm font-semibold transition-colors tap-bounce ${installPrompt && !isStandalone
              ? 'text-ink-600 dark:text-ink-300 hover:bg-paper-200/70 dark:hover:bg-ink-800'
              : 'bg-sage-600 hover:bg-sage-700 text-white shadow-soft-sm'
              }`}
          >
            {installPrompt && !isStandalone ? (
              'Maybe Later'
            ) : (
              <>
                Got It (<span className="arabic-text">جزاک اللہ خیراً</span>)
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
