import { createContext, useContext, type ReactNode } from 'react';
import type { PublicCourse } from '../features/catalog/types/models';
import type { SchoolPackage } from '../features/academic/api';
import type { PublicExam, PublicExamDetail } from '../features/exams/types';
import type { Lang } from '../i18n';

export interface PublicPageData {
  lang: Lang;
  path: string;
  page: 'home' | 'courses' | 'course-detail' | 'package' | 'exam-detail' | 'support' | 'about' | 'delivery' | 'terms' | 'privacy' | 'refunds' | 'not-found';
  pageNumber: number;
  pageSize: number;
  courses?: PublicCourse[];
  packages?: SchoolPackage[];
  exams?: PublicExam[];
  course?: PublicCourse;
  pkg?: SchoolPackage;
  exam?: PublicExamDetail;
  contact?: { email: string; phone: string; addressAr?: string | null; addressEn?: string | null; version: number } | null;
  origin?: string;
  indexing: boolean;
}
const Context = createContext<PublicPageData | null>(null);
export function PublicDataProvider({
  data,
  children,
}: {
  data: PublicPageData | null;
  children: ReactNode;
}): JSX.Element {
  return <Context.Provider value={data}>{children}</Context.Provider>;
}
export function usePublicData(): PublicPageData | null {
  return useContext(Context);
}
export function readPublicData(): PublicPageData | null {
  const node = document.getElementById('public-page-data');
  if (!node?.textContent) return null;
  try {
    return JSON.parse(node.textContent) as PublicPageData;
  } catch {
    return null;
  }
}
