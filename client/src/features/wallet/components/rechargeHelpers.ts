import { isValidSenderPhone, normalizeArabicDigits } from '../../../utils/digits';

export type RechargeFieldKey = 'amount' | 'transferDate' | 'senderName' | 'senderPhone';
export type UploadStage = 'idle' | 'compressing' | 'encoding' | 'uploading';

export const QUICK_AMOUNTS_EGP = [100, 200, 300, 500] as const;

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result ?? '');
      const comma = url.indexOf(',');
      if (comma < 0) reject(new Error('unreadable'));
      else resolve(url.slice(comma + 1));
    };
    reader.onerror = () => reject(new Error('unreadable'));
    reader.readAsDataURL(file);
  });
}

export function todayLocalIsoDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function initialAmountFromHash(): string {
  try {
    const query = window.location.hash.split('?')[1] ?? '';
    const raw = normalizeArabicDigits(new URLSearchParams(query).get('amount') ?? '').trim();
    if (/^\d+(\.\d{1,2})?$/.test(raw) && Number(raw) > 0) return raw;
  } catch {
    /* ignore */
  }
  return '';
}

export function readReturnPurchaseHash(): string | null {
  try {
    const saved = window.sessionStorage.getItem('fayq_return_purchase_hash');
    return saved && (saved.startsWith('#/purchase/') || saved.startsWith('#/package/'))
      ? saved
      : null;
  } catch {
    return null;
  }
}

export function validateRechargeForm(params: {
  piastres: number | null;
  transferDate: string;
  senderName: string;
  senderPhone: string;
  file: File | null;
  ar: boolean;
  proofRequiredText: string;
  proofTooLargeText: string;
}): {
  fieldErrors: Partial<Record<RechargeFieldKey, string>>;
  fileError: string | null;
  firstErrorId: string | null;
} {
  const { piastres, transferDate, senderName, senderPhone, file, ar, proofRequiredText, proofTooLargeText } =
    params;
  const fieldErrors: Partial<Record<RechargeFieldKey, string>> = {};
  if (piastres === null || piastres <= 0) {
    fieldErrors.amount = ar
      ? 'أدخل مبلغًا صحيحًا بالجنيه المصري، مثل 200 أو 250.50.'
      : 'Enter a valid EGP amount, like 200 or 250.50';
  }
  if (!transferDate.trim()) {
    fieldErrors.transferDate = ar ? 'يرجى اختيار تاريخ التحويل.' : 'Select the transfer date.';
  }
  if (!senderName.trim()) {
    fieldErrors.senderName = ar
      ? 'أدخل اسم صاحب الحساب المُحوَّل منه.'
      : 'Enter the name on the sending account.';
  }
  if (!isValidSenderPhone(senderPhone)) {
    fieldErrors.senderPhone = ar
      ? 'أدخل رقم هاتف صحيحًا، مثل +201012345678 أو 01012345678.'
      : 'Enter a valid phone number, like +201012345678 or 01012345678.';
  }

  let fileError: string | null = null;
  if (file === null) {
    fileError = proofRequiredText;
  } else if (file.size > 5 * 1024 * 1024) {
    fileError = proofTooLargeText;
  }

  const firstErrorId = fieldErrors.amount
    ? 'rch-amount'
    : fieldErrors.transferDate
      ? 'rch-date'
      : fieldErrors.senderName
        ? 'rch-sender'
        : fieldErrors.senderPhone
          ? 'rch-phone'
          : fileError
            ? 'rch-proof'
            : null;

  return { fieldErrors, fileError, firstErrorId };
}
