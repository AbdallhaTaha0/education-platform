/** Layout-shaped loading skeletons matching real student screens. */
import { Card } from './Card';

export function WalletSkeleton({ label }: { label: string }): JSX.Element {
  return (
    <div role="status" aria-live="polite" aria-busy="true" className="fayq-fade-in space-y-6">
      <span className="sr-only">{label}</span>
      <Card tone="elevated" className="rounded-2xl !p-5 sm:!p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-2.5">
            <div className="fayq-skeleton h-3 w-24 rounded-full" />
            <div className="fayq-skeleton h-8 w-40 rounded-full" />
          </div>
          <div className="fayq-skeleton h-11 w-36 rounded-control" />
        </div>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        {[0, 1].map((i) => (
          <Card key={i} className="rounded-2xl !p-4 sm:!p-5">
            <div className="fayq-skeleton h-4 w-32 rounded-full" />
            <div className="fayq-skeleton mt-3 h-3 w-48 rounded-full" />
            <div className="fayq-skeleton mt-4 h-9 w-full rounded-control" />
          </Card>
        ))}
      </div>
      <div className="space-y-3">
        {[0, 1, 2].map((i) => (
          <Card key={i} className="flex items-center justify-between gap-3 rounded-2xl !p-4 sm:!p-5">
            <div className="space-y-2">
              <div className="fayq-skeleton h-5 w-28 rounded-full" />
              <div className="fayq-skeleton h-3 w-44 rounded-full" />
            </div>
            <div className="fayq-skeleton h-6 w-20 rounded-full" />
          </Card>
        ))}
      </div>
    </div>
  );
}

export function WalletRowsSkeleton({ label }: { label: string }): JSX.Element {
  return (
    <div role="status" aria-live="polite" aria-busy="true" className="space-y-3">
      <span className="sr-only">{label}</span>
      {[0, 1, 2].map((i) => (
        <Card key={i} className="flex items-center justify-between gap-3 rounded-2xl !p-4">
          <div className="space-y-2">
            <div className="fayq-skeleton h-4 w-36 rounded-full" />
            <div className="fayq-skeleton h-3 w-24 rounded-full" />
          </div>
          <div className="fayq-skeleton h-5 w-20 rounded-full" />
        </Card>
      ))}
    </div>
  );
}

export function RechargeInstructionsSkeleton({ label }: { label: string }): JSX.Element {
  return (
    <div role="status" aria-live="polite" aria-busy="true" className="fayq-fade-in space-y-3">
      <span className="sr-only">{label}</span>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="rounded-xl border border-border bg-surface p-3.5">
            <div className="fayq-skeleton h-4 w-24 rounded-full" />
            <div className="fayq-skeleton mt-2 h-3 w-16 rounded-full" />
          </div>
        ))}
      </div>
      <Card className="rounded-xl !p-4">
        <div className="fayq-skeleton h-4 w-40 rounded-full" />
        <div className="fayq-skeleton mt-3 h-10 w-full rounded-control" />
      </Card>
    </div>
  );
}

export function NotificationsSkeleton({ label }: { label: string }): JSX.Element {
  return (
    <div role="status" aria-live="polite" aria-busy="true" className="fayq-fade-in space-y-4">
      <span className="sr-only">{label}</span>
      <Card className="rounded-2xl !p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="fayq-skeleton h-3 w-24 rounded-full" />
            <div className="fayq-skeleton h-8 w-14 rounded-full" />
          </div>
          <div className="flex gap-2.5">
            <div className="fayq-skeleton h-10 w-24 rounded-control" />
            <div className="fayq-skeleton h-10 w-32 rounded-control" />
          </div>
        </div>
      </Card>
      <div className="space-y-3">
        {[0, 1, 2].map((i) => (
          <Card key={i} className="rounded-2xl !p-5">
            <div className="flex items-start gap-3">
              <div className="fayq-skeleton mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full" />
              <div className="flex-1 space-y-2">
                <div className="fayq-skeleton h-4 w-1/2 rounded-full" />
                <div className="fayq-skeleton h-3 w-5/6 rounded-full" />
                <div className="fayq-skeleton h-3 w-28 rounded-full" />
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

export function LearningDashboardSkeleton({ label }: { label: string }): JSX.Element {
  return (
    <div
      data-testid="learning-loading"
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="fayq-fade-in space-y-4"
    >
      <p className="sr-only">{label}</p>
      <div className="grid gap-4 md:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className="rounded-2xl border border-border bg-surface p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex-1 space-y-2">
                <div className="fayq-skeleton h-5 w-3/4 rounded-full" />
                <div className="fayq-skeleton h-6 w-44 rounded-lg" />
              </div>
              <div className="fayq-skeleton h-6 w-16 rounded-full" />
            </div>
            <div className="mt-4 rounded-xl border border-border/80 bg-field/70 p-3.5">
              <div className="flex justify-between">
                <div className="fayq-skeleton h-3 w-24 rounded-full" />
                <div className="fayq-skeleton h-4 w-10 rounded-full" />
              </div>
              <div className="fayq-skeleton mt-2.5 h-2.5 w-full rounded-full" />
            </div>
            <div className="mt-4 flex gap-2">
              <div className="fayq-skeleton h-11 w-36 rounded-control" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
