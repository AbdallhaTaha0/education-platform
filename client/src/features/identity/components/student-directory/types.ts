export interface StudentRow {
  id: string;
  displayName: string;
  email: string;
  phone?: string;
  createdAt: string;
  disabledAt?: string | null;
  disabledReason?: string | null;
}

export interface StudentSubscriptionRow {
  id: string;
  courseId: string;
  courseTitleAr: string | null;
  courseTitleEn: string | null;
  packagePurchaseId: string | null;
  packageDerived: boolean;
  startsAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  revokedReason: string | null;
  state: 'ACTIVE' | 'EXPIRED' | 'SCHEDULED' | 'REVOKED';
}

export interface StudentWalletPayload {
  readOnly: true;
  balancePiastres: number;
  ledgerBalancePiastres: number;
  matches: boolean;
  updatedAt: string | null;
  entries: Array<{
    id: string;
    amountPiastres: number;
    entryType: string;
    refType: string;
    refId: string;
    createdAt: string;
  }>;
  purchases: Array<{
    id: string;
    courseId: string;
    pricePiastres: number;
    accessMode: string;
    durationDays: number | null;
    createdAt: string;
  }>;
  packagePurchases?: Array<{
    id: string;
    titleAr: string;
    titleEn: string;
    pricePiastres: number;
    endsAt: string;
    createdAt: string;
  }>;
}

export interface StudentPageData {
  students: StudentRow[];
  nextCursor: string | null;
}
