/** Mobile tab bar + assessments/notes/files panels below the lesson player. */
import { useRef, type ReactNode } from 'react';

export type BelowPlayerTab = 'assessments' | 'notes' | 'files';

export function BelowPlayerTabs({
  activeTab,
  onTabChange,
  filesCount,
  assessmentsPanel,
  notesPanel,
  filesPanel,
  lang,
}: {
  activeTab: BelowPlayerTab;
  onTabChange: (tab: BelowPlayerTab) => void;
  filesCount: number;
  assessmentsPanel: ReactNode;
  notesPanel: ReactNode;
  filesPanel: ReactNode;
  lang: 'ar' | 'en';
}): JSX.Element {
  const tabRefs = useRef<Record<BelowPlayerTab, HTMLButtonElement | null>>({
    assessments: null,
    notes: null,
    files: null,
  });

  const tabs = [
    ['assessments', lang === 'ar' ? 'الاختبارات' : 'Assessments', 'lesson-assessments-anchor'],
    ['notes', lang === 'ar' ? 'ملاحظاتك' : 'Notes', 'lesson-panel-notes'],
    [
      'files',
      lang === 'ar' ? `الملفات (${filesCount})` : `Files (${filesCount})`,
      'lesson-panel-files',
    ],
  ] as const;

  return (
    <div className="mt-4">
      <div
        role="tablist"
        aria-label={lang === 'ar' ? 'أقسام الدرس' : 'Lesson panels'}
        className="mb-3 flex gap-1 rounded-xl border border-border bg-field p-1 lg:hidden"
      >
        {tabs.map(([tabId, tabLabel, panelId], idx, list) => (
          <button
            key={tabId}
            ref={(el) => {
              tabRefs.current[tabId] = el;
            }}
            type="button"
            role="tab"
            id={`lesson-tab-${tabId}`}
            aria-selected={activeTab === tabId}
            aria-controls={panelId}
            tabIndex={activeTab === tabId ? 0 : -1}
            onClick={() => onTabChange(tabId)}
            onKeyDown={(e) => {
              const rtl = lang === 'ar';
              let nextIdx: number | null = null;
              if (e.key === 'ArrowRight')
                nextIdx = (idx + (rtl ? -1 : 1) + list.length) % list.length;
              else if (e.key === 'ArrowLeft')
                nextIdx = (idx + (rtl ? 1 : -1) + list.length) % list.length;
              else if (e.key === 'Home') nextIdx = 0;
              else if (e.key === 'End') nextIdx = list.length - 1;
              if (nextIdx === null) return;
              e.preventDefault();
              const nextId = list[nextIdx][0];
              onTabChange(nextId);
              tabRefs.current[nextId]?.focus();
            }}
            className={`min-h-[44px] flex-1 rounded-lg px-2.5 py-2 text-xs font-bold tabular-nums transition-colors sm:text-sm ${
              activeTab === tabId ? 'bg-primary text-primary-ink' : 'text-muted hover:text-ink'
            }`}
          >
            {tabLabel}
          </button>
        ))}
      </div>
      <div
        id="lesson-assessments-anchor"
        role="tabpanel"
        aria-labelledby="lesson-tab-assessments"
        className={`scroll-mt-24 ${activeTab !== 'assessments' ? 'max-lg:hidden' : ''}`}
      >
        {assessmentsPanel}
      </div>
      <div
        id="lesson-panel-notes"
        role="tabpanel"
        aria-labelledby="lesson-tab-notes"
        className={activeTab !== 'notes' ? 'max-lg:hidden' : ''}
      >
        {notesPanel}
      </div>
      <div
        id="lesson-panel-files"
        role="tabpanel"
        aria-labelledby="lesson-tab-files"
        className={activeTab !== 'files' ? 'max-lg:hidden' : ''}
      >
        {filesPanel}
      </div>
    </div>
  );
}
