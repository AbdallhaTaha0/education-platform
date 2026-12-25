export interface AnnouncementDraft {
  audience: 'ALL' | 'FIRST_SECONDARY' | 'SECOND_SECONDARY' | 'COURSE';
  courseId: string;
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
}

export const ANNOUNCEMENT_DRAFT_KEY = 'fayq:admin:announcement-draft';

export function emptyAnnouncementDraft(): AnnouncementDraft {
  return {
    audience: 'ALL',
    courseId: '',
    titleAr: '',
    titleEn: '',
    bodyAr: '',
    bodyEn: '',
  };
}

function getStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function loadAnnouncementDraft(): AnnouncementDraft {
  const storage = getStorage();
  if (!storage) return emptyAnnouncementDraft();
  try {
    const raw = storage.getItem(ANNOUNCEMENT_DRAFT_KEY);
    if (!raw) return emptyAnnouncementDraft();
    const parsed = JSON.parse(raw) as Partial<AnnouncementDraft>;
    const audience =
      parsed.audience === 'FIRST_SECONDARY' ||
      parsed.audience === 'SECOND_SECONDARY' ||
      parsed.audience === 'COURSE'
        ? parsed.audience
        : 'ALL';
    return {
      audience,
      courseId: typeof parsed.courseId === 'string' ? parsed.courseId : '',
      titleAr: typeof parsed.titleAr === 'string' ? parsed.titleAr : '',
      titleEn: typeof parsed.titleEn === 'string' ? parsed.titleEn : '',
      bodyAr: typeof parsed.bodyAr === 'string' ? parsed.bodyAr : '',
      bodyEn: typeof parsed.bodyEn === 'string' ? parsed.bodyEn : '',
    };
  } catch {
    return emptyAnnouncementDraft();
  }
}

export function saveAnnouncementDraft(draft: AnnouncementDraft): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(ANNOUNCEMENT_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Ignore quota or storage restriction failures.
  }
}

export function clearAnnouncementDraft(): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(ANNOUNCEMENT_DRAFT_KEY);
  } catch {
    // Ignore storage restriction failures.
  }
}
