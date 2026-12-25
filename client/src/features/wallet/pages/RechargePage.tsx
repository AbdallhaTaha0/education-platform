import { useAuth } from '../../../auth';
import { localizeCode, useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { FormActions } from '../../../components/ui/FormActions';
import { Card, Container } from '../../../components/ui/Card';
import { IconArrowStart } from '../../../components/ui/Icons';
import { Notice, Loading } from '../../../components/ui/Notice';
import { RechargeInstructionsSkeleton } from '../../../components/ui/Skeletons';
import { loginHashWithReturn } from '../../identity/loginReturn';
import { RechargeChannelStep } from '../components/RechargeChannelStep';
import { RechargeDetailsStep } from '../components/RechargeDetailsStep';
import { RechargeProofStep } from '../components/RechargeProofStep';
import { RechargeSubmittedCard } from '../components/RechargeSubmittedCard';
import { useRechargeForm } from '../hooks/useRechargeForm';

export function RechargePage({ go }: { go: (hash: string) => void }): JSX.Element {
  const { status, lastAuthCode } = useAuth();
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const form = useRechargeForm();

  if (status === 'loading') {
    return (
      <main id="main">
        <section className="py-8">
          <Container><Loading text={t.loading} /></Container>
        </section>
      </main>
    );
  }

  if (status === 'anonymous') {
    const returnTo =
      typeof window !== 'undefined' && window.location.hash ? window.location.hash : '#/wallet/recharge';
    return (
      <main id="main">
        <section className="py-8">
          <Container>
            <Card elevated className="mx-auto max-w-[560px] rounded-2xl !p-6 text-start">
              <h1 className="text-2xl font-extrabold text-ink sm:text-3xl">{t.rechargeTitle}</h1>
              <div className="mt-4">
                <Notice kind="info">
                  {lastAuthCode === 'SESSION_EXPIRED' ? t.sessionExpiredNotice : t.needLogin}
                </Notice>
                <FormActions className="mt-3">
                  <Button
                    variant="primary"
                    onClick={() => go(loginHashWithReturn(returnTo, lastAuthCode === 'SESSION_EXPIRED'))}
                  >
                    {t.navLogin}
                  </Button>
                </FormActions>
              </div>
            </Card>
          </Container>
        </section>
      </main>
    );
  }

  if (form.doneId !== null) {
    return <RechargeSubmittedCard doneId={form.doneId} piastres={form.piastres} go={go} />;
  }

  return (
    <main id="main">
      <section className="py-5 text-start md:py-7">
        <Container>
          <div className="mx-auto max-w-3xl space-y-5">
            <div className="space-y-3">
              <div>
                <a
                  href="#/wallet"
                  onClick={(e) => { e.preventDefault(); go('#/wallet'); }}
                  className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-bold text-primary-strong no-underline hover:underline"
                >
                  <IconArrowStart size={15} />
                  <span>{t.backToWallet}</span>
                </a>
                <h1 className="page-title text-ink">{t.rechargeTitle}</h1>
              </div>
              {form.instructions === null || form.channelOptions.length > 0 ? (
                <Notice kind="info" inline>{t.rechargeNoAutoCredit}</Notice>
              ) : null}
            </div>

            {form.instructions === null ? (
              form.instructionsError ? (
                <div className="space-y-2">
                  <Notice kind="error">
                    {ar ? 'تعذّر تحميل طرق التحويل. يرجى المحاولة مرة أخرى.' : 'Could not load transfer methods. Please retry.'}
                  </Notice>
                  <Button variant="secondary" onClick={() => void form.reload()}>{t.retry}</Button>
                </div>
              ) : (
                <RechargeInstructionsSkeleton label={t.loading} />
              )
            ) : !form.channelOptions.length ? (
              <Card elevated className="rounded-2xl border-border-strong !p-6">
                <Notice kind="info">
                  {ar
                    ? 'الشحن غير متاح حاليًا لعدم تفعيل طرق التحويل. يرجى التواصل مع فريق الدعم للمساعدة.'
                    : 'Recharge is temporarily unavailable because no transfer methods are configured. Contact support for assistance.'}
                </Notice>
                <FormActions className="mt-4">
                  <Button variant="primary" onClick={() => go('#/support')}>
                    {ar ? 'تواصل مع الدعم' : 'Contact support'}
                  </Button>
                  <Button variant="secondary" onClick={() => go('#/wallet')}>{t.backToWallet}</Button>
                </FormActions>
              </Card>
            ) : null}

            {form.errorCode !== null ? <Notice kind="error">{localizeCode(t, form.errorCode)}</Notice> : null}

            {form.instructions === null || form.channelOptions.length > 0 ? (
              <Card elevated className="form-card min-w-0 rounded-2xl !p-5 sm:!p-6">
                <form onSubmit={(e) => void form.onSubmit(e)} noValidate>
                  <fieldset disabled={form.busy || !form.channelOptions.length} className="space-y-6">
                    <RechargeChannelStep
                      channelOptions={form.channelOptions}
                      channel={form.channel}
                      receiving={form.receiving}
                      ar={ar}
                      label={t.fieldChannel}
                      channelLabel={form.channelLabel}
                      onSelect={form.setChannel}
                    />
                    <RechargeDetailsStep
                      amount={form.amount}
                      transferDate={form.transferDate}
                      reference={form.reference}
                      senderName={form.senderName}
                      senderPhone={form.senderPhone}
                      fieldErrors={form.fieldErrors}
                      onAmountChange={(val) => { form.setAmount(val); form.clearFieldError('amount'); }}
                      onTransferDateChange={(val) => { form.setTransferDate(val); form.clearFieldError('transferDate'); }}
                      onReferenceChange={form.setReference}
                      onSenderNameChange={(val) => { form.setSenderName(val); form.clearFieldError('senderName'); }}
                      onSenderPhoneChange={(val) => { form.setSenderPhone(val); form.clearFieldError('senderPhone'); }}
                    />
                    <RechargeProofStep
                      file={form.file}
                      previewUrl={form.previewUrl}
                      fileError={form.fileError}
                      uploadStage={form.uploadStage}
                      ar={ar}
                      onPickFile={form.handlePickFile}
                      onRemoveFile={form.handleRemoveFile}
                    />
                  </fieldset>
                  {!form.formReady && !form.busy && !form.compressing && form.channelOptions.length > 0 ? (
                    <p className="mt-5 text-sm font-medium text-ink/80">
                      {ar
                        ? 'أكمل بيانات التحويل المطلوبة (*) وأرفق صورة الإيصال لتفعيل زر الإرسال.'
                        : 'Complete the required transfer details (*) and attach your receipt proof to enable submission.'}
                    </p>
                  ) : null}
                  <FormActions>
                    <Button
                      type="submit"
                      disabled={!form.formReady}
                      className="disabled:!border-primary/45 disabled:!bg-primary/20 disabled:!text-ink/80"
                      disabledReason={
                        form.busy || form.compressing
                          ? undefined
                          : !form.channelOptions.length
                            ? {
                                ar: 'لا توجد طريقة تحويل متاحة حاليًا. يرجى التواصل مع فريق الدعم قبل إرسال طلب شحن.',
                                en: 'No transfer method is available. Contact support before sending a recharge request.',
                              }
                            : {
                                ar: 'أكمل بيانات التحويل وأرفق صورة الإيصال أولًا.',
                                en: 'Complete transfer details and attach receipt proof first.',
                              }
                      }
                    >
                      <span key={form.busy ? 'busy' : 'idle'} className="fayq-label-swap inline-flex items-center">
                        {form.busy ? <Loading text={t.submitting} /> : t.submitRecharge}
                      </span>
                    </Button>
                    <Button variant="secondary" disabled={form.busy} onClick={() => go('#/wallet')}>
                      {t.cancel}
                    </Button>
                  </FormActions>
                </form>
              </Card>
            ) : null}
          </div>
        </Container>
      </section>
    </main>
  );
}
