import { useState } from 'react';
import { useLang } from '../../../i18n';
import { useAuth } from '../../../auth';
import { HomeCourseCarousel } from '../components/HomeCourseCarousel';
import { HomeHeroSection } from '../components/HomeHeroSection';
import { HomeAudienceSection } from '../components/HomeAudienceSection';
import { HomeHowAndFoundersSection } from '../components/HomeHowAndFoundersSection';
import { HomeFaqAndCta } from '../components/HomeFaqAndCta';
import { getScrollBehavior } from '../../../utils/scroll';
import '../styles/homeLanding.css';

export function HomePage({ onSelectCourse }: { onSelectCourse: (slug: string) => void }): JSX.Element {
  const { lang } = useLang();
  const { user } = useAuth();
  const [grade, setGrade] = useState('');

  const c = (arText: string, enText: string): string => (lang === 'ar' ? arText : enText);

  function jumpTo(id: string): void {
    const target = document.getElementById(id);
    if (!target) return;
    target.scrollIntoView({
      behavior: getScrollBehavior(),
      block: 'start',
    });
    target.focus({ preventScroll: true });
  }

  return (
    <main id="main" className="hl-root overflow-x-clip bg-canvas text-ink">
      <HomeHeroSection c={c} onJumpTo={jumpTo} onSelectGrade={setGrade} />
      <HomeCourseCarousel
        grade={grade}
        onGradeChange={setGrade}
        onSelectCourse={onSelectCourse}
      />
      <HomeAudienceSection c={c} />
      <HomeHowAndFoundersSection lang={lang} c={c} />
      <HomeFaqAndCta lang={lang} c={c} isAuthenticated={Boolean(user)} />
    </main>
  );
}
