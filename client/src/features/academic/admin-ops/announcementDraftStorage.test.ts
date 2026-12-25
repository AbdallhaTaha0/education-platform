import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ANNOUNCEMENT_DRAFT_KEY,
  clearAnnouncementDraft,
  emptyAnnouncementDraft,
  loadAnnouncementDraft,
  saveAnnouncementDraft,
} from './announcementDraftStorage';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe('announcementDraftStorage', () => {
  beforeEach(() => {
    vi.stubGlobal('window', { sessionStorage: createMemoryStorage() });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('persists draft across simulated route unmount and remount', () => {
    const draft = {
      audience: 'COURSE' as const,
      courseId: 'course-123',
      titleAr: 'إعلان مهم',
      titleEn: 'Important update',
      bodyAr: 'تفاصيل الإعلان',
      bodyEn: 'Announcement details',
    };
    saveAnnouncementDraft(draft);
    expect(loadAnnouncementDraft()).toEqual(draft);
  });

  it('clears persisted draft cleanly', () => {
    saveAnnouncementDraft({
      ...emptyAnnouncementDraft(),
      titleAr: 'مسودة',
    });
    clearAnnouncementDraft();
    expect(loadAnnouncementDraft()).toEqual(emptyAnnouncementDraft());
  });

  it('falls back gracefully on corrupt JSON', () => {
    window.sessionStorage.setItem(ANNOUNCEMENT_DRAFT_KEY, '{not-json');
    expect(loadAnnouncementDraft()).toEqual(emptyAnnouncementDraft());
  });
});
