import { useState } from 'react';
import { useAuth } from '../../auth';
import { useLang } from '../../i18n';
import { Container } from '../../components/ui/Card';
import { Notice } from '../../components/ui/Notice';
import { PageHeader } from '../../components/ui/PageHeader';
import {
  clearAnnouncementDraft,
  loadAnnouncementDraft,
  saveAnnouncementDraft,
} from './admin-ops/announcementDraftStorage';
import { AnalyticsSection } from './admin-ops/AnalyticsSection';
import { AnnouncementsSection, type AnnouncementDraft } from './admin-ops/AnnouncementsSection';
import { AuditSection } from './admin-ops/AuditSection';
import { CouponsSection } from './admin-ops/CouponsSection';
import { SECTION_META, type OpsSection } from './admin-ops/types';

export type { OpsSection };

export function AdminOpsSectionPage({ section }: { section: OpsSection }): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const { user } = useAuth();
  const meta = SECTION_META[section];
  // Persist announcement draft in sessionStorage so it survives route-keyed ErrorBoundary remounts (MAJOR-2).
  const [announcementDraft, setAnnouncementDraft] = useState<AnnouncementDraft>(
    loadAnnouncementDraft,
  );

  function handleAnnouncementDraftChange(next: AnnouncementDraft): void {
    setAnnouncementDraft(next);
    saveAnnouncementDraft(next);
  }

  function handleAnnouncementSent(): void {
    setAnnouncementDraft((prev) => ({
      ...prev,
      titleAr: '',
      titleEn: '',
      bodyAr: '',
      bodyEn: '',
    }));
    clearAnnouncementDraft();
  }

  return (
    <main id="main">
      <Container>
        <section
          data-testid={`admin-ops-page-${section}`}
          className="space-y-5 py-6 text-start md:py-8"
        >
          <PageHeader
            title={ar ? meta.titleAr : meta.titleEn}
            description={ar ? meta.descAr : meta.descEn}
          />

          {user?.role !== 'ADMIN' ? (
            <div className="max-w-2xl">
              <Notice kind="error" inline>
                <span className="block">
                  {ar
                    ? 'هذه الصفحة متاحة لحسابات الإدارة فقط.'
                    : 'This section is available to administrator accounts only.'}
                </span>
                <a
                  href="#/dashboard"
                  className="mt-1 inline-flex font-bold underline underline-offset-2"
                >
                  {ar ? 'العودة إلى لوحة حسابي' : 'Back to my dashboard'}
                </a>
              </Notice>
            </div>
          ) : section === 'analytics' ? (
            <AnalyticsSection ar={ar} />
          ) : section === 'coupons' ? (
            <CouponsSection ar={ar} />
          ) : section === 'announcements' ? (
            <AnnouncementsSection
              ar={ar}
              draft={announcementDraft}
              onDraftChange={handleAnnouncementDraftChange}
              onSent={handleAnnouncementSent}
            />
          ) : (
            <AuditSection ar={ar} />
          )}
        </section>
      </Container>
    </main>
  );
}
