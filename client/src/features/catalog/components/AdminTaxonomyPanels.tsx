import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../../../auth';
import { localizeCode, useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { Notice } from '../../../components/ui/Notice';
import { IconBook, IconUsers } from '../../../components/ui/Icons';
import { fetchAdminSubjects, fetchAdminTeachers } from '../api/client';
import type { AdminSubject, AdminTeacher } from '../types/models';
import { EMPTY_SUB, SubjectsPanel } from './taxonomy/SubjectsPanel';
import { EMPTY_TEACHER, TeachersPanel } from './taxonomy/TeachersPanel';
import type { TaxonomyItemDraft } from './taxonomy/TaxonomyItemRow';

export function AdminTaxonomyPanels({ onChanged }: { onChanged?: () => void }): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === 'ar';
  const [openTab, setOpenTab] = useState<'none' | 'subjects' | 'teachers'>('none');
  const [subjects, setSubjects] = useState<AdminSubject[]>([]);
  const [teachers, setTeachers] = useState<AdminTeacher[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Lifted form/edit drafts so switching tabs preserves in-progress edits (Minor-7 / HEAD parity).
  const [subForm, setSubForm] = useState<TaxonomyItemDraft>(EMPTY_SUB);
  const [editSubId, setEditSubId] = useState<string | null>(null);
  const [editSub, setEditSub] = useState<TaxonomyItemDraft>(EMPTY_SUB);
  const [tForm, setTForm] = useState<TaxonomyItemDraft>(EMPTY_TEACHER);
  const [editTeacherId, setEditTeacherId] = useState<string | null>(null);
  const [editTeacher, setEditTeacher] = useState<TaxonomyItemDraft>(EMPTY_TEACHER);

  const load = useCallback(async () => {
    try {
      const [s, te] = await Promise.all([fetchAdminSubjects(), fetchAdminTeachers()]);
      setSubjects(s);
      setTeachers(te);
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRefresh = useCallback(async () => {
    await load();
    onChanged?.();
  }, [load, onChanged]);

  const runAction = useCallback(
    async (action: () => Promise<void>) => {
      if (busy) return;
      setBusy(true);
      setError(null);
      try {
        await action();
        await handleRefresh();
      } catch (err) {
        setError(err instanceof ApiError ? err.code : 'SERVICE_ERROR');
      } finally {
        setBusy(false);
      }
    },
    [busy, handleRefresh],
  );

  return (
    <section
      className="my-6 space-y-4"
      aria-label={ar ? 'إدارة المواد والمدرسين' : 'Manage subjects and teachers'}
    >
      <div className="flex flex-wrap gap-3 tabular-nums">
        <Button
          type="button"
          size="sm"
          variant={openTab === 'subjects' ? 'admin' : 'secondary'}
          aria-expanded={openTab === 'subjects'}
          onClick={() => setOpenTab(openTab === 'subjects' ? 'none' : 'subjects')}
        >
          <IconBook size={16} />
          <span>
            {t.manageSubjects} ({subjects.length})
          </span>
        </Button>
        <Button
          type="button"
          size="sm"
          variant={openTab === 'teachers' ? 'admin' : 'secondary'}
          aria-expanded={openTab === 'teachers'}
          onClick={() => setOpenTab(openTab === 'teachers' ? 'none' : 'teachers')}
        >
          <IconUsers size={16} />
          <span>
            {t.manageTeachers} ({teachers.length})
          </span>
        </Button>
      </div>

      {error ? <Notice kind="error">{localizeCode(t, error)}</Notice> : null}

      {openTab === 'subjects' ? (
        <SubjectsPanel
          subjects={subjects}
          busy={busy}
          subForm={subForm}
          setSubForm={setSubForm}
          editSubId={editSubId}
          setEditSubId={setEditSubId}
          editSub={editSub}
          setEditSub={setEditSub}
          run={runAction}
        />
      ) : null}

      {openTab === 'teachers' ? (
        <TeachersPanel
          teachers={teachers}
          busy={busy}
          tForm={tForm}
          setTForm={setTForm}
          editTeacherId={editTeacherId}
          setEditTeacherId={setEditTeacherId}
          editTeacher={editTeacher}
          setEditTeacher={setEditTeacher}
          run={runAction}
        />
      ) : null}
    </section>
  );
}
