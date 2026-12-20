import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useLang } from '../../i18n';
import { ConfirmDialog } from './Dialog';

type Blocker = () => string | null;

interface UnsavedContextValue {
  register: (id: string, blocker: Blocker) => () => void;
  hasBlockers: () => boolean;
  confirmLeave: () => Promise<boolean>;
  confirmMessage: (message: string) => Promise<boolean>;
}

const Context = createContext<UnsavedContextValue | null>(null);

/** Guards in-memory admin drafts with an accessible ConfirmDialog; no content or session data is stored locally. */
export function UnsavedChangesProvider({ children }: { children: ReactNode }): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const blockers = useRef(new Map<string, Blocker>());
  const resolverRef = useRef<((confirmed: boolean) => void) | null>(null);
  const [dialogMessage, setDialogMessage] = useState<string | null>(null);

  const register = useCallback((id: string, blocker: Blocker) => {
    blockers.current.set(id, blocker);
    return () => {
      blockers.current.delete(id);
    };
  }, []);

  const hasBlockers = useCallback(() => {
    let blocked = false;
    for (const blocker of blockers.current.values()) {
      if (blocker()) blocked = true;
    }
    return blocked;
  }, []);

  const confirmMessage = useCallback((message: string): Promise<boolean> => {
    if (!message) return Promise.resolve(true);
    if (resolverRef.current) {
      resolverRef.current(false);
      resolverRef.current = null;
    }
    return new Promise<boolean>((resolve) => {
      resolverRef.current = resolve;
      setDialogMessage(message);
    });
  }, []);

  const confirmLeave = useCallback((): Promise<boolean> => {
    const messages: string[] = [];
    for (const blocker of blockers.current.values()) {
      const msg = blocker();
      if (msg && !messages.includes(msg)) {
        messages.push(msg);
      }
    }
    if (messages.length === 0) return Promise.resolve(true);
    return confirmMessage(messages.join(' '));
  }, [confirmMessage]);

  const handleResolve = useCallback((confirmed: boolean) => {
    setDialogMessage(null);
    const resolve = resolverRef.current;
    resolverRef.current = null;
    resolve?.(confirmed);
  }, []);

  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent): void => {
      if (hasBlockers()) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [hasBlockers]);

  useEffect(() => {
    return () => {
      if (resolverRef.current) {
        resolverRef.current(false);
        resolverRef.current = null;
      }
    };
  }, []);

  const value = useMemo(
    () => ({ register, hasBlockers, confirmLeave, confirmMessage }),
    [register, hasBlockers, confirmLeave, confirmMessage],
  );

  return (
    <Context.Provider value={value}>
      {children}
      <ConfirmDialog
        open={dialogMessage !== null}
        title={ar ? 'تغييرات غير محفوظة' : 'Unsaved changes'}
        body={dialogMessage ?? ''}
        confirmLabel={ar ? 'مغادرة بدون حفظ' : 'Discard changes'}
        cancelLabel={ar ? 'العودة للحفظ' : 'Keep editing'}
        onConfirm={() => handleResolve(true)}
        onCancel={() => handleResolve(false)}
      />
    </Context.Provider>
  );
}

export function useHasUnsavedChanges(): () => boolean {
  return useContext(Context)?.hasBlockers ?? (() => false);
}

export function useConfirmNavigation(): () => Promise<boolean> {
  return useContext(Context)?.confirmLeave ?? (() => Promise.resolve(true));
}

export function useUnsavedChanges(dirty: boolean, message: string): () => Promise<boolean> {
  const context = useContext(Context);
  const id = useId();
  const current = useRef({ dirty, message });
  current.current = { dirty, message };
  useEffect(
    () => context?.register(id, () => (current.current.dirty ? current.current.message : null)),
    [context, id],
  );
  return useCallback(() => {
    if (!current.current.dirty) return Promise.resolve(true);
    if (!context) return Promise.resolve(true);
    return context.confirmMessage(current.current.message);
  }, [context]);
}
