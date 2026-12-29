import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ApiError, useAuth } from '../../../auth';
import { useUnsavedChanges } from '../../../components/ui/UnsavedChanges';
import { useLang } from '../../../i18n';
import { newIdempotencyKey } from '../../../utils';
import { compressPhotoIfNeeded } from '../../../utils/compressImage';
import { normalizeSenderPhone, parseEgpToPiastres } from '../../../utils/digits';
import { requestProofUploadIntent, submitRecharge } from '../api/client';
import { usePaymentInstructions } from './useWallet';
import type { RechargeChannel } from '../types/models';
import {
  fileToBase64,
  initialAmountFromHash,
  todayLocalIsoDate,
  validateRechargeForm,
  type RechargeFieldKey,
  type UploadStage,
} from '../components/rechargeHelpers';

export function useRechargeForm() {
  const { t, lang } = useLang();
  const { user } = useAuth();
  const ar = lang === 'ar';
  const { instructions, instructionsError, reload } = usePaymentInstructions();
  const [amount, setAmount] = useState(() => initialAmountFromHash());
  const [channel, setChannel] = useState<RechargeChannel | ''>('');
  const [reference, setReference] = useState('');
  const [senderName, setSenderName] = useState('');
  const [senderPhone, setSenderPhone] = useState('');
  const prefilledRef = useRef({ name: '', phone: '', done: false });
  const [transferDate, setTransferDate] = useState(() => todayLocalIsoDate());
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<RechargeFieldKey, string>>>({});
  const [busy, setBusy] = useState(false);
  const [compressing, setCompressing] = useState(false);
  const [uploadStage, setUploadStage] = useState<UploadStage>('idle');
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [doneId, setDoneId] = useState<string | null>(null);
  const keyRef = useRef<string | null>(null);
  const pickGenRef = useRef(0);
  const submittingRef = useRef(false);
  const uploadedDirectRef = useRef<{ file: File; storageKey: string } | null>(null);

  useEffect(() => {
    if (prefilledRef.current.done || !user) return;
    prefilledRef.current.done = true;
    const initName = user.displayName ?? '';
    const initPhone = user.phone ?? '';
    prefilledRef.current.name = initName;
    prefilledRef.current.phone = initPhone;
    if (initName) setSenderName((prev) => prev || initName);
    if (initPhone) setSenderPhone((prev) => prev || initPhone);
  }, [user]);

  useUnsavedChanges(
    doneId === null &&
      Boolean(
        reference ||
          file ||
          (senderName && senderName !== prefilledRef.current.name) ||
          (senderPhone && senderPhone !== prefilledRef.current.phone),
      ),
    ar
      ? 'لديك بيانات طلب شحن غير مُرسَلة. هل تريد المغادرة وفقدان البيانات؟'
      : 'You have unsent recharge details. Leave and discard them?',
  );

  useEffect(() => {
    keyRef.current = null;
  }, [amount, channel, reference, senderName, senderPhone, transferDate, file]);

  useEffect(() => {
    if (channel === '' && instructions && instructions.length > 0) {
      setChannel(instructions[0].channel);
    }
  }, [channel, instructions]);

  useEffect(() => {
    if (!file || !file.type.startsWith('image/')) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const piastres = useMemo(() => parseEgpToPiastres(amount), [amount]);
  const channelOptions = useMemo(() => (instructions ?? []).map((c) => c.channel), [instructions]);
  const receiving =
    instructions?.find((c) => c.channel === channel) ??
    (instructions?.length === 1 ? instructions[0] : undefined);

  const channelLabel = (c: RechargeChannel): string =>
    c === 'INSTAPAY' ? t.channelInstapay : c === 'BANK_TRANSFER' ? t.channelBank : t.channelMobile;

  function clearFieldError(key: RechargeFieldKey): void {
    setErrorCode(null);
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  function handlePickFile(picked: File | null): void {
    const gen = ++pickGenRef.current;
    setFileError(null);
    if (!picked) {
      uploadedDirectRef.current = null;
      setCompressing(false);
      setUploadStage('idle');
      setFile(null);
      return;
    }
    setCompressing(true);
    setUploadStage('compressing');
    void compressPhotoIfNeeded(picked)
      .then((ready) => {
        if (pickGenRef.current !== gen) return;
        uploadedDirectRef.current = null;
        setFile(ready);
      })
      .finally(() => {
        if (pickGenRef.current === gen) {
          setCompressing(false);
          setUploadStage('idle');
        }
      });
  }

  function handleRemoveFile(): void {
    pickGenRef.current += 1;
    uploadedDirectRef.current = null;
    setCompressing(false);
    setUploadStage('idle');
    setFile(null);
    setFileError(null);
  }

  async function onSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (submittingRef.current || busy || compressing || !channelOptions.length) return;
    setErrorCode(null);
    const validation = validateRechargeForm({
      piastres,
      transferDate,
      senderName,
      senderPhone,
      file,
      ar,
      proofRequiredText: t.proofRequired,
      proofTooLargeText: t.proofTooLarge,
    });
    if (Object.keys(validation.fieldErrors).length > 0 || validation.fileError !== null || channel === '') {
      setFieldErrors(validation.fieldErrors);
      setFileError(validation.fileError);
      if (validation.firstErrorId) document.getElementById(validation.firstErrorId)?.focus();
      if (channel === '') setErrorCode('VALIDATION_ERROR');
      return;
    }
    if (piastres === null || file === null) return;
    submittingRef.current = true;
    setBusy(true);
    setUploadStage('encoding');
    try {
      if (keyRef.current === null) keyRef.current = newIdempotencyKey();
      const fileMime = file.type || 'application/octet-stream';
      let proofStorageKey: string | undefined;
      let proofBase64: string | undefined;

      // Prefer direct-to-R2 presigned PUT (~0 Worker RAM); reuse cached key on retry to preserve idempotency.
      try {
        if (uploadedDirectRef.current && uploadedDirectRef.current.file === file) {
          proofStorageKey = uploadedDirectRef.current.storageKey;
        } else {
          setUploadStage('uploading');
          const intent = await requestProofUploadIntent({
            filename: file.name,
            mime: fileMime,
            byteSize: file.size,
          });
          const putRes = await fetch(intent.uploadUrl, {
            method: 'PUT',
            headers: {
              'Content-Type': intent.contentType,
              'If-None-Match': '*',
            },
            body: file,
          });
          if (!putRes.ok) {
            throw new ApiError(502, 'STORAGE_UPLOAD_FAILED', 'Direct proof upload failed.');
          }
          proofStorageKey = intent.storageKey;
          uploadedDirectRef.current = { file, storageKey: intent.storageKey };
        }
      } catch (directErr) {
        if (directErr instanceof ApiError && directErr.code === 'STORAGE_UNCONFIGURED') {
          setUploadStage('encoding');
          proofBase64 = await fileToBase64(file).catch(() => {
            throw new ApiError(400, 'VALIDATION_ERROR', 'Unreadable proof file.');
          });
          setUploadStage('uploading');
        } else {
          throw directErr;
        }
      }

      const created = await submitRecharge({
        amountPiastres: piastres,
        channel,
        reference,
        senderName,
        senderPhone: normalizeSenderPhone(senderPhone),
        transferDate,
        proofFilename: file.name,
        proofMime: fileMime,
        ...(proofStorageKey ? { proofStorageKey } : { proofBase64 }),
        idempotencyKey: keyRef.current,
      });
      setDoneId(created.id);
    } catch (err) {
      setErrorCode(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
    } finally {
      submittingRef.current = false;
      setBusy(false);
      setUploadStage('idle');
    }
  }

  const formReady =
    !busy &&
    !compressing &&
    channelOptions.length > 0 &&
    piastres !== null &&
    piastres > 0 &&
    Boolean(transferDate.trim()) &&
    Boolean(senderName.trim()) &&
    Boolean(senderPhone.trim()) &&
    file !== null;

  return {
    instructions, instructionsError, reload,
    amount, setAmount, channel, setChannel, reference, setReference,
    senderName, setSenderName, senderPhone, setSenderPhone, transferDate, setTransferDate,
    file, previewUrl, fileError, fieldErrors, busy, compressing, uploadStage,
    errorCode, doneId, piastres, channelOptions, receiving, formReady,
    channelLabel, clearFieldError, handlePickFile, handleRemoveFile, onSubmit,
  };
}
