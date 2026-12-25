import { useRef, useState, type KeyboardEvent } from 'react';
import { getAudienceData, type AudienceKey, type CopyFn } from '../homeData';

interface HomeAudienceSectionProps {
  c: CopyFn;
}

export function HomeAudienceSection({ c }: HomeAudienceSectionProps): JSX.Element {
  const [audience, setAudience] = useState<AudienceKey>('student');
  const studentTabRef = useRef<HTMLButtonElement | null>(null);
  const parentTabRef = useRef<HTMLButtonElement | null>(null);
  const audienceData = getAudienceData(c);

  function onAudienceKeyDown(e: KeyboardEvent<HTMLButtonElement>, current: AudienceKey): void {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const next: AudienceKey = current === 'student' ? 'parent' : 'student';
      setAudience(next);
      (next === 'student' ? studentTabRef : parentTabRef).current?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      setAudience('student');
      studentTabRef.current?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      setAudience('parent');
      parentTabRef.current?.focus();
    }
  }

  return (
    <section
      id="audience"
      aria-labelledby="audience-title"
      className="bg-[#070a0d] py-14 text-white min-[641px]:py-[88px]"
    >
      <div className="mx-auto w-full max-w-content px-4 min-[481px]:px-5">
        <div className="mb-[22px] flex flex-wrap items-end justify-between gap-3 min-[641px]:mb-[30px] min-[641px]:gap-4">
          <div>
            <h2 id="audience-title" className="m-0 text-[clamp(26px,3.1vw,38px)] font-black leading-[1.22] text-white">
              {c('ليه الطلاب وأولياء الأمور بيختاروا FAYQ؟', 'Why students & parents choose FAYQ')}
            </h2>
            <p className="mt-1.5 mb-0 text-base font-semibold text-[#b5c6d2]">
              {c('اختار وضعك عشان تشوف اللي يهمك بالظبط في المنصة.', 'Pick your view to see what matters most to you.')}
            </p>
          </div>
          <div
            role="tablist"
            aria-label={c('عرض المميزات حسب المستخدم', 'Audience view')}
            className="grid w-full grid-cols-2 gap-1.5 rounded-[14px] border border-white/10 bg-[#0d141b] p-[5px] shadow-[inset_0_2px_6px_rgba(0,0,0,0.45)] min-[641px]:inline-flex min-[641px]:w-auto"
          >
            {(['student', 'parent'] as const).map((key) => {
              const active = audience === key;
              return (
                <button
                  key={key}
                  ref={key === 'student' ? studentTabRef : parentTabRef}
                  id={`tab-${key}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls="audience-panel"
                  tabIndex={active ? 0 : -1}
                  onClick={() => setAudience(key)}
                  onKeyDown={(e) => onAudienceKeyDown(e, key)}
                  className={`min-h-[44px] cursor-pointer rounded-[10px] border-0 px-[22px] text-[15px] font-extrabold transition-[background-color,color,box-shadow] duration-200 ${
                    active
                      ? 'bg-[#00e5f5] text-[#070a0d] shadow-[0_2px_8px_rgba(0,229,245,0.3),inset_0_1px_0_rgba(255,255,255,0.35)]'
                      : 'bg-transparent text-[#b5c6d2] hover:text-white'
                  }`}
                >
                  {key === 'student' ? c('أنا طالب', 'Student') : c('أنا ولي أمر', 'Parent')}
                </button>
              );
            })}
          </div>
        </div>

        <div
          id="audience-panel"
          role="tabpanel"
          aria-labelledby={`tab-${audience}`}
          className="mt-[34px] grid grid-cols-1 gap-3.5 min-[641px]:grid-cols-3 min-[961px]:gap-[22px]"
        >
          {audienceData[audience].map((card) => (
            <div
              key={card.key}
              className="rounded-[20px] bg-[#0d141b] px-4 py-5 shadow-[var(--elev-aud-card)] transition-[transform,box-shadow] duration-200 hover:-translate-y-1 hover:shadow-[var(--elev-aud-card-hover)] min-[961px]:px-6 min-[961px]:py-7"
            >
              <div className="mb-[18px] grid h-12 w-12 place-items-center rounded-[14px] bg-[rgba(0,229,245,0.13)] text-[#00e5f5] shadow-[inset_0_0_0_1px_rgba(0,229,245,0.2)]">
                {card.icon}
              </div>
              <h3 className="m-0 mb-2.5 text-[19.5px] font-black text-white">{card.title}</h3>
              <p className="m-0 text-[15px] font-medium leading-[1.72] text-[#b8c9d4]">{card.body}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
