import { useState } from 'react';
import { useAuth } from '../../../auth';
import { isSuperAdmin } from '../../identity/permissions';
import { localizeCode, useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { Container } from '../../../components/ui/Card';
import { IconReceipt, IconWallet } from '../../../components/ui/Icons';
import { Loading, Notice } from '../../../components/ui/Notice';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Pagination } from '../../../components/ui/Pagination';
import { SectionPanel, SectionTabs, type SectionTab } from '../../../components/ui/SectionTabs';
import type { AdminRechargeRow } from '../types/models';
import { InstaPaySettings } from '../components/InstaPaySettings';
import { AdminRechargeFilters } from '../components/AdminRechargeFilters';
import { AdminRechargeRowCard } from '../components/AdminRechargeRowCard';
import { AdminRechargeReviewDialog } from '../components/AdminRechargeReviewDialog';
import { useAdminRecharge } from '../hooks/useAdminRecharge';

const paymentTabs: SectionTab[] = [
  {
    id: 'review',
    ar: 'مراجعة طلبات الشحن',
    en: 'Review recharge requests',
    descriptionAr: 'راجع بيانات الطلب وصورة الإيصال الأول قبل الموافقة. إرسال الطالب للطلب مش بيضيف رصيد تلقائي.',
    descriptionEn: 'Check the request and transfer receipt before approving credit. Submission alone never adds credit.',
  },
  {
    id: 'instapay',
    ar: 'إعدادات استقبال إنستاباي',
    en: 'InstaPay receiving details',
    descriptionAr: 'عدّل رقم أو عنوان الاستقبال واسم المستلم والتعليمات بالعربي والإنجليزي، وبعدين احفظ.',
    descriptionEn: 'Edit the receiving number/address, recipient and bilingual instructions, then save your changes.',
  },
  {
    id: 'vodafone',
    ar: 'إعدادات استقبال فودافون كاش',
    en: 'Vodafone Cash receiving details',
    descriptionAr: 'عدّل بيانات فودافون كاش بشكل مستقل عن إنستاباي. لو عطّلت الطريقة دي، هتتمنع الطلبات الجديدة بس.',
    descriptionEn: 'Edit Vodafone Cash independently of InstaPay. Disabling it prevents only new requests.',
  },
];

export function AdminRechargePage(): JSX.Element {
  const { user } = useAuth();
  const canManagePaymentSettings = isSuperAdmin(user);
  const [paymentTab, setPaymentTab] = useState('review');
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const visibleTabs = canManagePaymentSettings ? paymentTabs : [paymentTabs[0]];
  const effectiveTab = canManagePaymentSettings ? paymentTab : 'review';
  const state = useAdminRecharge(effectiveTab, (next) => {
    setPaymentTab(canManagePaymentSettings ? next : 'review');
  });

  const channelBadgeLabel = (ch: AdminRechargeRow['channel']): string =>
    ch === 'INSTAPAY' ? t.channelInstapay : ch === 'BANK_TRANSFER' ? t.channelBank : t.channelMobile;

  return (
    <main id="main">
      <section className="py-6 text-start md:py-8">
        <Container>
          <PageHeader icon={<IconWallet size={20} />} title={t.adminRechargeTitle} />
          <SectionTabs
            compactMobile
            tabs={visibleTabs}
            value={effectiveTab}
            prefix="admin-payments"
            label={ar ? 'إدارة الشحن وطرق الدفع' : 'Recharge and payment management'}
            disabled={state.busy || state.selected !== null}
            onChange={(next) => setPaymentTab(canManagePaymentSettings ? next : 'review')}
          />
          {canManagePaymentSettings ? (
            <>
              <SectionPanel tab={paymentTabs[1]} prefix="admin-payments" active={effectiveTab === 'instapay'}>
                {effectiveTab === 'instapay' ? <InstaPaySettings expanded /> : null}
              </SectionPanel>
              <SectionPanel tab={paymentTabs[2]} prefix="admin-payments" active={effectiveTab === 'vodafone'}>
                {effectiveTab === 'vodafone' ? <InstaPaySettings method="vodafone-cash" expanded /> : null}
              </SectionPanel>
            </>
          ) : null}
          <SectionPanel tab={paymentTabs[0]} prefix="admin-payments" active={effectiveTab === 'review'}>
            <AdminRechargeFilters
              search={state.search}
              date={state.date}
              filter={state.filter}
              channelFilter={state.channelFilter}
              totalCount={state.pagination.total}
              loading={state.loading}
              busy={state.busy}
              exportBusy={state.exportBusy}
              channelBadgeLabel={channelBadgeLabel}
              onSearchChange={(val) => { state.setSearch(val); state.setPage(1); }}
              onDateChange={(val) => { state.setDate(val); state.setPage(1); }}
              onFilterChange={(val) => { state.setFilter(val); state.setPage(1); }}
              onChannelChange={(val) => { state.setChannelFilter(val); state.setPage(1); }}
              onClearFilters={() => {
                state.setSearch('');
                state.setDate('');
                state.setChannelFilter('');
                state.setPage(1);
              }}
              onRefresh={() => void state.reload()}
              onExportCsv={() => void state.exportRechargesCsv()}
            />
            {state.loading ? <Loading text={t.loading} /> : null}
            {state.error !== null ? (
              <div className="mt-4"><Notice kind="error">{localizeCode(t, state.error)}</Notice></div>
            ) : null}
            {!state.loading && state.rows.length === 0 ? (
              <div className="mt-4 flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border-strong bg-surface/60 px-6 py-8 text-center">
                <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-admin-border bg-admin-selected text-admin" aria-hidden="true">
                  <IconReceipt size={22} />
                </span>
                <p className="text-sm font-bold text-ink">{t.queueEmpty}</p>
                {state.filter !== '' || state.search || state.date || state.channelFilter ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      state.setFilter('');
                      state.setSearch('');
                      state.setDate('');
                      state.setChannelFilter('');
                      state.setPage(1);
                    }}
                  >
                    <span>{ar ? 'عرض كل الطلبات' : 'Show all requests'}</span>
                  </Button>
                ) : null}
              </div>
            ) : null}
            <ul className="mt-4 space-y-3">
              {state.rows.length > 0 && !state.shown.length ? (
                <li className="text-sm text-muted">
                  {ar
                    ? 'مفيش طلبات مطابقة للبحث ده. امسح البحث أو التاريخ عشان تشوف كل الطلبات.'
                    : 'No matching loaded requests. Clear search or date.'}
                </li>
              ) : null}
              {state.shown.map((row) => (
                <AdminRechargeRowCard
                  key={row.id}
                  row={row}
                  isNew={state.newRowIds.has(row.id)}
                  copiedPhone={state.copiedPhoneId === row.id}
                  ar={ar}
                  channelBadgeLabel={channelBadgeLabel}
                  onCopyPhone={(id, phone) => void state.copyPhone(id, phone)}
                  onOpen={state.open}
                />
              ))}
            </ul>
            {state.pagination.total > state.pagination.pageSize ? (
              <Pagination
                {...state.pagination}
                id="admin-requests"
                disabled={state.loading || state.busy || state.selected !== null}
                onPage={state.setPage}
                onSize={(size) => { state.setPageSize(size); state.setPage(1); }}
              />
            ) : null}
            <AdminRechargeReviewDialog
              selected={state.selected}
              decision={state.decision}
              verified={state.verified}
              reason={state.reason}
              reasonMissing={state.reasonMissing}
              reasonRef={state.reasonRef}
              busy={state.busy}
              dialogError={state.dialogError}
              dialogDone={state.dialogDone}
              nextPending={
                state.selected
                  ? state.rows.find((r) => r.status === 'PENDING' && r.id !== state.selected?.id)
                  : undefined
              }
              channelBadgeLabel={channelBadgeLabel}
              onDecisionChange={(d) => {
                state.setDecision(d);
                if (d === 'APPROVE') state.setReasonMissing(false);
              }}
              onVerifiedChange={state.setVerified}
              onReasonChange={(val) => {
                state.setReason(val);
                if (val.trim()) state.setReasonMissing(false);
              }}
              onSubmit={() => void state.submitReview()}
              onOpenNext={state.open}
              onClose={state.closeDialog}
            />
          </SectionPanel>
        </Container>
      </section>
    </main>
  );
}
