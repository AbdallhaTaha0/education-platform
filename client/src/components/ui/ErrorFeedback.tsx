import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useLang } from '../../i18n';
import { IconAlert, IconClose } from './Icons';

type FeedbackKind = 'error' | 'success';
interface Feedback { id: string; content: ReactNode; kind: FeedbackKind }
interface FeedbackActions { show: (id: string, content: ReactNode, kind: FeedbackKind) => void; remove: (id: string) => void }
const Context = createContext<FeedbackActions | null>(null);

export function AnimatedCheck({ size = 18 }: { size?: number }): JSX.Element {
  return (
    <svg
      aria-hidden="true"
      className="fayq-check-draw shrink-0"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4.5 12.5L9.5 17.5L19.5 6.5" pathLength={1} />
    </svg>
  );
}

const MAX_TOASTS = 5;
const SUCCESS_AUTO_DISMISS_MS = 5000;

function ToastMessage({
  message,
  dismissLabel,
  onRemove,
}: {
  message: Feedback;
  dismissLabel: string;
  onRemove: (id: string) => void;
}): JSX.Element {
  const [offset, setOffset] = useState(0);
  const [paused, setPaused] = useState(false);
  const dragRef = useRef<{ id: number; startX: number; dx: number; moved: boolean } | null>(null);
  const onRemoveRef = useRef(onRemove);
  onRemoveRef.current = onRemove;

  useEffect(() => {
    if (message.kind !== 'success' || paused) return;
    const timer = setTimeout(() => {
      onRemoveRef.current(message.id);
    }, SUCCESS_AUTO_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [message.id, message.kind, paused]);

  function onPointerDown(event: PointerEvent<HTMLDivElement>): void {
    setPaused(true);
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if ((event.target as HTMLElement).closest('button')) return;
    dragRef.current = { id: event.pointerId, startX: event.clientX, dx: 0, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>): void {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    drag.dx = event.clientX - drag.startX;
    if (Math.abs(drag.dx) > 4) drag.moved = true;
    if (drag.moved) setOffset(drag.dx);
  }

  function onPointerEnd(event: PointerEvent<HTMLDivElement>): void {
    setPaused(false);
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag || drag.id !== event.pointerId) return;
    if (Math.abs(drag.dx) > 90) onRemove(message.id);
    else setOffset(0);
  }

  return (
    <div
      role={message.kind === 'error' ? 'alert' : 'status'}
      data-testid={`${message.kind}-feedback-message`}
      className={`fayq-toast-in pointer-events-auto flex items-start gap-3 rounded-card border p-3.5 text-sm font-semibold shadow-lift ${message.kind === 'success' ? 'border-success-fg/80 bg-success-bg text-success-fg' : 'border-error-fg/80 bg-error-bg text-error-fg'}`}
      style={{ transform: offset ? `translateX(${offset}px)` : undefined, touchAction: 'pan-y' }}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPaused(false);
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
    >
      <span aria-hidden="true" className="mt-0.5 shrink-0">
        {message.kind === 'success' ? <AnimatedCheck size={18} /> : <IconAlert size={18} />}
      </span>
      <div className="min-w-0 flex-1 break-words">{message.content}</div>
      <button type="button" className="inline-flex min-h-[44px] min-w-[44px] flex-none cursor-pointer items-center justify-center rounded-control transition-[background-color,transform] duration-150 ease-[var(--ease-out)] hover:bg-canvas/20 active:scale-[0.97]" aria-label={dismissLabel} onClick={() => onRemove(message.id)}><IconClose size={18} /></button>
    </div>
  );
}

/** In-memory action feedback; never stores errors or credentials in browser storage. */
export function FeedbackProvider({ children }: { children: ReactNode }): JSX.Element {
  const { lang } = useLang();
  const [messages, setMessages] = useState<Feedback[]>([]);
  const show = useCallback((id: string, content: ReactNode, kind: FeedbackKind) => {
    setMessages((current) => {
      const next = [...current.filter((message) => message.id !== id), { id, content, kind }];
      return next.length > MAX_TOASTS ? next.slice(next.length - MAX_TOASTS) : next;
    });
  }, []);
  const remove = useCallback((id: string) => setMessages((current) => current.filter((message) => message.id !== id)), []);
  const actions = useMemo(() => ({ show, remove }), [show, remove]);
  return <Context.Provider value={actions}>{children}{messages.length ? createPortal(
    <div className="pointer-events-none fixed bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] end-4 z-[60] flex max-h-[min(45vh,24rem)] w-[min(28rem,calc(100vw-2rem))] flex-col gap-3 overflow-y-auto max-md:bottom-[calc(7rem+env(safe-area-inset-bottom,0px))]" data-testid="error-feedback-stack" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      {messages.map((message) => (
        <ToastMessage
          key={message.id}
          message={message}
          dismissLabel={message.kind === 'success' ? (lang === 'ar' ? 'إغلاق رسالة النجاح' : 'Dismiss success message') : (lang === 'ar' ? 'إغلاق رسالة الخطأ' : 'Dismiss error message')}
          onRemove={remove}
        />
      ))}
    </div>, document.body) : null}</Context.Provider>;
}

function ActionFeedback({ children, kind }: { children: ReactNode; kind: FeedbackKind }): JSX.Element | null {
  const actions = useContext(Context); const id = useId();
  useEffect(() => {
    if (!actions) return;
    actions.show(id, children, kind);
    return () => actions.remove(id);
  }, [actions, id, children, kind]);
  // Keep isolated component renderers usable without the application provider.
  return actions ? null : (
    <div role={kind === 'error' ? 'alert' : 'status'} className={`fayq-toast-in mb-4 flex items-start gap-2.5 rounded-card border px-4 py-3 text-sm font-semibold ${kind === 'error' ? 'border-error-fg/80 bg-error-bg text-error-fg' : 'border-success-fg/80 bg-success-bg text-success-fg'}`}>
      <span aria-hidden="true" className="mt-0.5 shrink-0">{kind === 'error' ? <IconAlert size={18} /> : <AnimatedCheck size={18} />}</span>
      <span className="min-w-0 flex-1">{children}</span>
    </div>
  );
}

export const ErrorFeedbackProvider = FeedbackProvider;
export function ErrorFeedback({ children }: { children: ReactNode }) { return <ActionFeedback kind="error">{children}</ActionFeedback>; }
export function SuccessFeedback({ children }: { children: ReactNode }) { return <ActionFeedback kind="success">{children}</ActionFeedback>; }

/** Action confirmation survives a form closing or a successful navigation. */
export function useSuccessFeedback(): (content: ReactNode) => void {
  const actions = useContext(Context);
  const id = useId();
  return useCallback((content: ReactNode) => { actions?.show(id, content, 'success'); }, [actions, id]);
}
