export type RechargeChannel = 'INSTAPAY' | 'BANK_TRANSFER' | 'MOBILE_WALLET';
export type RechargeStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface WalletView {
  balancePiastres: number;
  updatedAt: string;
}

export interface PaymentInstruction {
  qrUrl?: string;
  channel: RechargeChannel;
  accountLabel: string;
  instructionsAr: string;
  instructionsEn: string;
}

export interface RechargeRequestView {
  id: string;
  amountPiastres: number;
  channel: RechargeChannel;
  status: RechargeStatus;
  createdAt: string;
  reviewedAt: string | null;
  rejectReason: string | null;
  proofFilename: string;
  proofDeletionDate: string | null;
}

export interface AdminRechargeRow extends RechargeRequestView {
  studentId: string;
  referenceNorm: string;
  senderName: string;
  senderPhone?: string;
  transferDate: string;
  proofSize: number;
}

import { formatMoney } from '../../../utils/format';

/** Integer piastres → localized EGP string via canonical formatMoney. */
export function formatEgp(piastres: number, lang: 'ar' | 'en'): string {
  return formatMoney(piastres, lang === 'ar');
}
