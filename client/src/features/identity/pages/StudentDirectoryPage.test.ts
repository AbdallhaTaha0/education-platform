import { describe, expect, it } from 'vitest';
import {
  STUDENT_DRAWER_TABS,
  buildParentWhatsAppUrl,
  nextDrawerTabOnKey,
  studentInitials,
} from './studentDirectoryHelpers';

describe('studentDirectoryHelpers', () => {
  describe('studentInitials', () => {
    it('extracts two uppercase initials for multi-word English names', () => {
      expect(studentInitials('Abdallah Taha')).toBe('AT');
      expect(studentInitials('  yousef   waled  hosny ')).toBe('YW');
    });

    it('extracts initials for Arabic names', () => {
      expect(studentInitials('أحمد علي')).toBe('أع');
      expect(studentInitials('مريم')).toBe('مر');
    });

    it('handles single-word and empty names safely', () => {
      expect(studentInitials('Salma')).toBe('SA');
      expect(studentInitials('')).toBe('?');
      expect(studentInitials('   ')).toBe('?');
    });
  });

  describe('nextDrawerTabOnKey', () => {
    it('advances forward on ArrowLeft and backward on ArrowRight in RTL', () => {
      expect(nextDrawerTabOnKey('profile', 'ArrowLeft', true)).toBe('subscriptions');
      expect(nextDrawerTabOnKey('security', 'ArrowLeft', true)).toBe('profile');
      expect(nextDrawerTabOnKey('profile', 'ArrowRight', true)).toBe('security');
      expect(nextDrawerTabOnKey('wallet', 'ArrowRight', true)).toBe('subscriptions');
    });

    it('advances forward on ArrowRight and backward on ArrowLeft in LTR', () => {
      expect(nextDrawerTabOnKey('profile', 'ArrowRight', false)).toBe('subscriptions');
      expect(nextDrawerTabOnKey('security', 'ArrowRight', false)).toBe('profile');
      expect(nextDrawerTabOnKey('profile', 'ArrowLeft', false)).toBe('security');
    });

    it('supports Home and End keys and ignores unrelated keys', () => {
      expect(nextDrawerTabOnKey('wallet', 'Home', true)).toBe(STUDENT_DRAWER_TABS[0]);
      expect(nextDrawerTabOnKey('profile', 'End', false)).toBe(
        STUDENT_DRAWER_TABS[STUDENT_DRAWER_TABS.length - 1],
      );
      expect(nextDrawerTabOnKey('profile', 'Enter', true)).toBeNull();
      expect(nextDrawerTabOnKey('profile', 'Tab', false)).toBeNull();
    });
  });

  describe('buildParentWhatsAppUrl', () => {
    it('normalizes Egyptian local numbers starting with 0', () => {
      const url = buildParentWhatsAppUrl('0100 534 4365', 'Abdallah', true);
      expect(url).toContain('https://wa.me/201005344365?text=');
      expect(decodeURIComponent(url!)).toContain('Abdallah');
      expect(decodeURIComponent(url!)).toContain('السلام عليكم');
    });

    it('keeps international prefix digits and supports English text', () => {
      const url = buildParentWhatsAppUrl('+20 120 530 2126', 'Yousef', false);
      expect(url).toContain('https://wa.me/201205302126?text=');
      expect(decodeURIComponent(url!)).toContain('Hello parent of Yousef');
    });

    it('returns null when phone has no digits', () => {
      expect(buildParentWhatsAppUrl('', 'Test', true)).toBeNull();
      expect(buildParentWhatsAppUrl('   ---   ', 'Test', false)).toBeNull();
    });
  });
});
