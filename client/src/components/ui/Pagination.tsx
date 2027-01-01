import { usePublicData } from '../../seo/publicData';
import { Children, useState, useEffect, type ReactNode } from 'react';
import { useLang } from '../../i18n';
import { Button } from './Button';
import { FayqSelect } from './FayqSelect';
import { IconArrowEnd, IconArrowStart } from './Icons';
import { useConfirmNavigation } from './UnsavedChanges';

export interface PageInfo { page: number; pageSize: number; total: number }
export function Pagination({ page, pageSize, total, onPage, onSize, id, disabled = false, hrefForPage }: PageInfo & {
  onPage: (page: number) => void; onSize: (size: number) => void; id: string; disabled?: boolean; hrefForPage?: (page: number) => string;
}): JSX.Element {
  const { lang } = useLang(); const ar = lang === 'ar';
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const number = (value: number) => new Intl.NumberFormat(ar ? 'ar-EG-u-nu-latn' : 'en-GB').format(value);
  return <nav aria-label={ar ? 'صفحات القائمة' : 'List pages'} data-testid={`pagination-${id}`} className="my-5 flex flex-wrap items-center justify-center gap-3 rounded-card border border-border bg-surface p-3 tabular-nums">
    {hrefForPage && page > 1 ? <a className="footer-discovery min-h-[44px] inline-flex items-center gap-1.5 px-2" href={hrefForPage(page - 1)} data-testid="page-previous"><IconArrowStart size={16} /><span>{ar ? "السابق" : "Previous"}</span></a> : <Button variant="secondary" size="sm" disabled={disabled || page <= 1} disabledReason={!disabled && page <= 1 ? (ar ? 'أنت في الصفحة الأولى.' : 'You are on the first page.') : undefined} onClick={() => onPage(page - 1)} data-testid="page-previous"><IconArrowStart size={16} /><span>{ar ? 'السابق' : 'Previous'}</span></Button>}
    <span aria-live="polite" className="inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-sm font-medium text-muted"><bdi>{ar ? 'صفحة' : 'Page'} <span dir="ltr" className="inline-block"><strong className="font-bold text-ink">{number(page)}</strong> / {number(pages)}</span></bdi><span aria-hidden="true" className="text-border-strong">|</span><bdi><span dir="ltr" className="inline-block">{number(total ? (page - 1) * pageSize + 1 : 0)}–{number(Math.min(page * pageSize, total))}</span> {ar ? 'من' : 'of'} {number(total)}</bdi></span>
    {hrefForPage && page < pages ? <a className="footer-discovery min-h-[44px] inline-flex items-center gap-1.5 px-2" href={hrefForPage(page + 1)} data-testid="page-next"><span>{ar ? "التالي" : "Next"}</span><IconArrowEnd size={16} /></a> : <Button variant="secondary" size="sm" disabled={disabled || page >= pages} disabledReason={!disabled && page >= pages ? (ar ? 'أنت في الصفحة الأخيرة.' : 'You are on the last page.') : undefined} onClick={() => onPage(page + 1)} data-testid="page-next"><span>{ar ? 'التالي' : 'Next'}</span><IconArrowEnd size={16} /></Button>}
    <div className="flex items-center gap-2 text-sm text-muted"><span>{ar ? 'لكل صفحة' : 'Per page'}</span><FayqSelect ariaLabel={ar ? 'لكل صفحة' : 'Per page'} size="sm" className="w-[84px] tabular-nums" value={String(pageSize)} disabled={disabled} onChange={val => onSize(Number(val))} testId="page-size" options={[10,20,50].map(size => ({ value: String(size), label: number(size) }))} /></div>
  </nav>;
}

/** For already-loaded collections; hidden pages are not mounted. */
export function PaginatedCollection({ children, as: Wrapper = 'div', className = '', id, resetKey = '', disabled = false, revealIndex }: {
  children: ReactNode; as?: 'div' | 'ul'; className?: string; id: string; resetKey?: string; disabled?: boolean; revealIndex?: number;
}): JSX.Element {
  const items = Children.toArray(children); const confirmLeave = useConfirmNavigation();
  const publicData = usePublicData();
  const [hasClientFilter, setHasClientFilter] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const check = () =>
      setHasClientFilter(
        Array.from(new URLSearchParams(window.location.search).keys()).some((k) => k !== 'page' && k !== 'size'),
      );
    check();
    window.addEventListener('popstate', check);
    return () => window.removeEventListener('popstate', check);
  }, [resetKey]);
  const crawlPath =
    publicData?.page === 'courses' && id === 'public-courses' && !hasClientFilter
      ? '/' + publicData.lang + '/courses'
      : undefined;
  const [state, setState] = useState({ key: resetKey, page: crawlPath ? publicData!.pageNumber : 1, size: crawlPath ? publicData!.pageSize : 10 });
  const hrefForPage = crawlPath ? (next: number) => crawlPath + (next > 1 ? "?page=" + next : "") + (state.size !== 10 ? (next > 1 ? "&" : "?") + "size=" + state.size : "") : undefined;
  useEffect(() => { setState(current => {
    const next = current.key !== resetKey ? 1 : Math.min(current.page, Math.max(1, Math.ceil(items.length / current.size)));
    return current.key === resetKey && current.page === next ? current : { ...current, key: resetKey, page: next };
  }); }, [resetKey, items.length]);
  useEffect(() => {
    if (revealIndex === undefined || revealIndex < 0) return;
    setState(current => ({ ...current, key: resetKey, page: Math.floor(revealIndex / current.size) + 1 }));
  }, [revealIndex, resetKey]);
  const page = Math.min(state.key === resetKey ? state.page : 1, Math.max(1, Math.ceil(items.length / state.size)));
  return <><Wrapper className={className} data-testid={`paged-list-${id}`}>
    {items.slice((page - 1) * state.size, page * state.size)}
  </Wrapper>{items.length > 10 ? <Pagination id={id} page={page} pageSize={state.size} total={items.length} disabled={disabled} hrefForPage={hrefForPage}
    onPage={next => { void confirmLeave().then(ok => { if (ok) setState({ ...state, key: resetKey, page: next }); }); }}
    onSize={size => { void confirmLeave().then(ok => { if (!ok) return; if (crawlPath) { window.location.assign(crawlPath + (size === 10 ? "" : "?size=" + size)); return; } setState({ key: resetKey, page: 1, size }); }); }} /> : null}</>;
}
