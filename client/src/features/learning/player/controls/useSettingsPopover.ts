/** Manages mobile-sheet detection, focus trapping, and dismissal for the player settings menu. */
import { useEffect, useRef, useState } from 'react';
import { useModalKeyboard } from '../../../../components/ui/useModalKeyboard';
import type { PlayerSettingsPage } from './PlayerSettingsMenu';

export function useSettingsPopover({
  disabled,
  fullscreen,
  onSettingsOpenChange,
}: {
  disabled: boolean;
  fullscreen: boolean;
  onSettingsOpenChange?: (open: boolean) => void;
}) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsPage, setSettingsPage] = useState<PlayerSettingsPage>('main');
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 639px)').matches
      : false,
  );
  const useMobileSheet = isMobileViewport && !fullscreen;
  const settingsRef = useRef<HTMLDivElement>(null);
  const settingsButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 639px)');
    const onChange = (event: MediaQueryListEvent) => setIsMobileViewport(event.matches);
    setIsMobileViewport(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => { if (disabled) setSettingsOpen(false); }, [disabled]);
  useEffect(() => { onSettingsOpenChange?.(settingsOpen); }, [settingsOpen, onSettingsOpenChange]);
  useModalKeyboard(useMobileSheet && settingsOpen, () => setSettingsOpen(false), settingsRef);

  useEffect(() => {
    if (!settingsOpen) return;
    const panel = settingsRef.current;
    (panel?.querySelector<HTMLButtonElement>('[aria-pressed="true"]') ?? panel?.querySelector<HTMLButtonElement>('button:not(:disabled)'))?.focus();
    const dismiss = (event: PointerEvent) => {
      if (!settingsRef.current?.contains(event.target as Node) && !settingsButtonRef.current?.contains(event.target as Node)) {
        setSettingsOpen(false);
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSettingsOpen(false);
        settingsButtonRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', dismiss);
    if (!useMobileSheet) document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      if (!useMobileSheet) document.removeEventListener('keydown', escape);
    };
  }, [settingsOpen, settingsPage, useMobileSheet]);

  return {
    settingsOpen,
    setSettingsOpen,
    settingsPage,
    setSettingsPage,
    useMobileSheet,
    settingsRef,
    settingsButtonRef,
  };
}
