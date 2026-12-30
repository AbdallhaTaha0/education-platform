import { useEffect, useState } from 'react';
import { useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { formatDurationSeconds, type ExamLeaderboard } from '../types';
import {
  IconDownload,
  IconEye,
  IconEyeOff,
  IconMedal,
  IconTrophy,
} from './ExamIcons';
import { downloadHonorRollPng, renderHonorRollCanvas } from './HonorRollPoster';

interface ExamLeaderboardCardProps {
  leaderboard: ExamLeaderboard;
  showAdminActions?: boolean;
  onTogglePublic?: (next: boolean) => void;
  toggling?: boolean;
}

function RankCrest({ rank }: { rank: number }): JSX.Element {
  if (rank === 1) {
    return (
      <span
        className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border-2 border-[#f59e0b] bg-[#f59e0b]/15 text-[#d97706] shadow-rest"
        aria-hidden="true"
      >
        <IconTrophy size={24} />
      </span>
    );
  }
  if (rank === 2) {
    return (
      <span
        className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border-2 border-border-strong bg-elevated text-ink shadow-rest"
        aria-hidden="true"
      >
        <IconMedal size={20} />
      </span>
    );
  }
  return (
    <span
      className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border-2 border-[#c2783a]/70 bg-[#c2783a]/15 text-[#b45309] shadow-rest"
      aria-hidden="true"
    >
      <IconMedal size={20} />
    </span>
  );
}

export function ExamLeaderboardCard({
  leaderboard,
  showAdminActions = false,
  onTogglePublic,
  toggling = false,
}: ExamLeaderboardCardProps): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const label = (a: string, e: string) => (ar ? a : e);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const top3 = leaderboard.entries.slice(0, 3);
  // Staggered 2-1-3 order on desktop when 3 entries exist
  const podiumSlots =
    top3.length === 3 ? [top3[1]!, top3[0]!, top3[2]!] : top3;

  useEffect(() => {
    if (!previewUrl) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewUrl(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previewUrl]);

  function openPosterPreview(): void {
    const canvas = renderHonorRollCanvas(leaderboard, lang);
    setPreviewUrl(canvas.toDataURL('image/png'));
  }

  return (
    <section
      className="rounded-2xl border border-border bg-surface p-5 text-start shadow-rest sm:p-6"
      aria-label={label('لوحة الشرف', 'Honor roll')}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="flex items-center gap-2 text-xl font-extrabold text-ink">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-selected text-primary-strong">
                <IconTrophy size={20} />
              </span>
              <span>{label('لوحة شرف الأوائل', 'Honor Roll')}</span>
            </h3>
            {showAdminActions ? (
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                  leaderboard.leaderboardPublic
                    ? 'border-success-fg/35 bg-success-bg text-success-fg'
                    : 'border-border-strong bg-elevated text-muted'
                }`}
              >
                {leaderboard.leaderboardPublic ? <IconEye size={12} /> : <IconEyeOff size={12} />}
                {leaderboard.leaderboardPublic
                  ? label('ظاهرة للطلاب والزوار', 'Public')
                  : label('للأدمن فقط', 'Admin only')}
              </span>
            ) : null}
          </div>
          <p className="text-sm text-muted">
            {label(
              `إجمالي الطلاب المصنفين: ${leaderboard.totalRanked} (تُحتسب المحاولة الأولى فقط، ثم الأسرع عند التساوي)`,
              `Total ranked students: ${leaderboard.totalRanked} (first attempt only; tie-break by fastest time)`,
            )}
          </p>
        </div>

        {showAdminActions ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={toggling || !onTogglePublic}
              onClick={() => onTogglePublic?.(!leaderboard.leaderboardPublic)}
            >
              {leaderboard.leaderboardPublic ? <IconEyeOff size={15} /> : <IconEye size={15} />}
              <span>
                {leaderboard.leaderboardPublic
                  ? label('إخفاء عن الجمهور', 'Hide from public')
                  : label('إظهار للطلاب والزوار', 'Make public')}
              </span>
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={leaderboard.entries.length === 0}
              onClick={openPosterPreview}
            >
              <IconEye size={15} />
              <span>{label('معاينة البوستر', 'Preview poster')}</span>
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={leaderboard.entries.length === 0}
              onClick={() => downloadHonorRollPng(leaderboard, lang)}
            >
              <IconDownload size={15} />
              <span>{label('تصدير بوستر PNG', 'Export PNG poster')}</span>
            </Button>
          </div>
        ) : null}
      </div>

      {leaderboard.myRank ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary-strong/40 bg-selected px-4 py-3 text-sm font-bold text-ink">
          <span>
            {label(
              `ترتيبك #${leaderboard.myRank.rank} من ${leaderboard.totalRanked} طالب`,
              `Your rank: #${leaderboard.myRank.rank} of ${leaderboard.totalRanked} students`,
            )}
          </span>
          <span className="tabular-nums text-primary-strong">
            {leaderboard.myRank.scorePercent}% · {formatDurationSeconds(leaderboard.myRank.timeSpentSeconds)}
          </span>
        </div>
      ) : null}

      {leaderboard.entries.length === 0 ? (
        <p className="mt-5 rounded-xl border border-dashed border-border bg-elevated/40 p-8 text-center text-sm text-muted">
          {label(
            'لا توجد نتائج معتمدة في لوحة الشرف بعد.',
            'No graded results on the honor roll yet.',
          )}
        </p>
      ) : (
        <>
          {/* Staggered Desktop Podium */}
          {top3.length > 0 ? (
            <div
              className={`mt-6 grid grid-cols-1 gap-3 ${
                top3.length === 1
                  ? 'md:mx-auto md:max-w-sm'
                  : top3.length === 2
                    ? 'md:grid-cols-2'
                    : 'md:grid-cols-3 md:items-end'
              }`}
            >
              {podiumSlots.map((entry) => {
                const isFirst = entry.rank === 1;
                const isSecond = entry.rank === 2;
                const cardCls = isFirst
                  ? 'border-[#f59e0b]/65 bg-elevated shadow-lift md:pb-6 md:pt-6 ring-1 ring-[#f59e0b]/25'
                  : isSecond
                    ? 'border-border-strong bg-elevated/75 shadow-rest'
                    : 'border-[#c2783a]/45 bg-elevated/60 shadow-rest';
                return (
                  <div
                    key={`${entry.rank}-${entry.displayName}`}
                    className={`relative overflow-hidden rounded-2xl border p-5 text-center transition-transform duration-200 ease-[var(--ease-out)] hover:-translate-y-0.5 ${cardCls}`}
                  >
                    {isFirst ? (
                      <div
                        className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-cyan-brand via-[#fbbf24] to-cyan-brand"
                        aria-hidden="true"
                      />
                    ) : null}
                    <RankCrest rank={entry.rank} />
                    <p className="mt-2 text-xs font-black uppercase tracking-wider text-muted tabular-nums">
                      {label(`المركز #${entry.rank}`, `Rank #${entry.rank}`)}
                    </p>
                    <p className="mt-1 truncate text-base font-extrabold text-ink sm:text-lg">
                      {entry.displayName}
                    </p>
                    <p className="text-xs text-muted">
                      {entry.governorate || label('مصر', 'Egypt')}
                    </p>
                    <p className="mt-3 text-3xl font-black tabular-nums text-success-fg">
                      {entry.scorePercent}%
                    </p>
                    <p className="mt-0.5 text-xs font-semibold tabular-nums text-muted">
                      {entry.earnedPoints}/{entry.totalPoints} · {formatDurationSeconds(entry.timeSpentSeconds)}
                    </p>
                  </div>
                );
              })}
            </div>
          ) : null}

          {/* Ranked Table */}
          <div className="mt-6 overflow-x-auto rounded-xl border border-border">
            <table className="w-full min-w-[540px] border-collapse text-sm">
              <thead className="bg-elevated text-xs font-bold text-muted">
                <tr>
                  <th className="px-4 py-3 text-start">#</th>
                  <th className="px-4 py-3 text-start">{label('الطالب', 'Student')}</th>
                  <th className="px-4 py-3 text-start">{label('المحافظة', 'Governorate')}</th>
                  <th className="px-4 py-3 text-start">{label('الدرجة', 'Score')}</th>
                  <th className="px-4 py-3 text-start">{label('الزمن', 'Time')}</th>
                  {showAdminActions ? (
                    <th className="px-4 py-3 text-start">{label('تبديل التبويب', 'Tab switches')}</th>
                  ) : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {leaderboard.entries.map((entry) => {
                  const pct = Math.max(0, Math.min(100, Math.round(entry.scorePercent)));
                  return (
                    <tr
                      key={`${entry.rank}-${entry.displayName}-${entry.attemptId ?? ''}`}
                      className="bg-surface transition-colors hover:bg-elevated/50"
                    >
                      <td className="px-4 py-3 font-black tabular-nums text-primary-strong">
                        #{entry.rank}
                      </td>
                      <td className="px-4 py-3 font-bold text-ink">
                        <div>{entry.displayName}</div>
                        {showAdminActions && entry.studentEmail ? (
                          <div dir="ltr" className="text-xs font-normal text-muted">
                            {entry.studentEmail}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 text-muted">
                        {entry.governorate || label('مصر', 'Egypt')}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <span className="font-extrabold tabular-nums text-success-fg">
                            {entry.scorePercent}%
                          </span>
                          <span className="text-xs font-semibold tabular-nums text-muted">
                            ({entry.earnedPoints}/{entry.totalPoints})
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 w-24 overflow-hidden rounded-full bg-elevated">
                          <div
                            className="h-full rounded-full bg-success-fg"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </td>
                      <td className="px-4 py-3 tabular-nums text-muted">
                        {formatDurationSeconds(entry.timeSpentSeconds)}
                      </td>
                      {showAdminActions ? (
                        <td className="px-4 py-3 tabular-nums text-muted">
                          {entry.tabSwitchCount ?? 0}
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Live Social Media Poster Preview Modal */}
      {previewUrl ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={label('معاينة بوستر لوحة الشرف', 'Honor Roll poster preview')}
          className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/80 p-4 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewUrl(null);
          }}
        >
          <div className="flex max-h-[92vh] w-full max-w-lg flex-col gap-4 rounded-2xl border border-border-strong bg-surface p-5 shadow-lift">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-base font-extrabold text-ink">
                {label('معاينة بوستر السوشيال ميديا (1080×1350)', 'Social media poster preview (1080×1350)')}
              </h4>
              <Button variant="secondary" size="sm" onClick={() => setPreviewUrl(null)}>
                {label('إغلاق', 'Close')}
              </Button>
            </div>
            <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-xl border border-border bg-player p-2">
              <img
                src={previewUrl}
                alt={label('بوستر لوحة الشرف', 'Honor Roll poster')}
                className="max-h-[68vh] w-auto rounded-lg object-contain"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button
                size="sm"
                onClick={() => downloadHonorRollPng(leaderboard, lang)}
              >
                <IconDownload size={15} />
                <span>{label('تنزيل الصورة (PNG)', 'Download PNG')}</span>
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
