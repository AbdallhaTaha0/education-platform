import { useEffect, useMemo, useState } from 'react';
import { ApiError } from '../../../auth';
import { useLang } from '../../../i18n';
import { Button } from '../../../components/ui/Button';
import { Container } from '../../../components/ui/Card';
import { textInputClassName } from '../../../components/ui/Field';
import { IconCheck } from '../../../components/ui/Icons';
import { Loading, Notice } from '../../../components/ui/Notice';
import { publicHref } from '../../../seo/paths';
import { fetchPublicCourses } from '../../catalog/api/client';
import { publicPackages, type SchoolPackage } from '../../academic/api';
import { formatEgp, type PublicCourse } from '../../catalog/types/models';
import {
  adminArchiveExam,
  adminDeleteExam,
  adminGetExam,
  adminGetExamAttemptDetail,
  adminGetExamLeaderboard,
  adminImportExamJson,
  adminListExamAttempts,
  adminListExams,
  adminPublishExam,
  adminReviewExamAttempt,
  adminSaveExam,
  adminToggleExamLeaderboard,
} from '../api';
import { CodeBlockView } from '../components/CodeBlockView';
import {
  IconAward,
  IconChevronDown,
  IconChevronUp,
  IconCode,
  IconDownload,
  IconEye,
  IconEyeOff,
  IconFileText,
  IconPlus,
  IconTrash,
  IconTrophy,
  IconUpload,
} from '../components/ExamIcons';
import { ExamLeaderboardCard } from '../components/ExamLeaderboardCard';
import type {
  AdminExamAttemptDetail,
  AdminExamAttemptRow,
  AdminExamListItem,
  AdminExamQuestion,
  ExamAccessMode,
  ExamCodeLanguage,
  ExamLeaderboard,
  ExamPricingMode,
  ExamQuestionType,
  ExamResultReleaseMode,
} from '../types';

type ViewMode = 'list' | 'editor' | 'results';
type EditorTab = 'details' | 'access' | 'questions';
type ResultsTab = 'honor' | 'attempts';
type AttemptFilter = 'ALL' | 'PENDING_REVIEW' | 'GRADED' | 'IN_PROGRESS';

function toLocalInput(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function questionTypeLabel(type: ExamQuestionType, ar: boolean): string {
  switch (type) {
    case 'SINGLE_CHOICE':
      return ar ? 'اختيار من متعدد' : 'Single Choice';
    case 'TRUE_FALSE':
      return ar ? 'صح أو خطأ' : 'True / False';
    case 'MULTI_SELECT':
      return ar ? 'اختيار متعدد' : 'Multi-Select';
    case 'SHORT_ANSWER':
      return ar ? 'إجابة قصيرة' : 'Short Answer';
    case 'ORDERING':
      return ar ? 'ترتيب الخطوات' : 'Ordering';
    case 'MATCHING':
      return ar ? 'توصيل' : 'Matching';
    case 'ESSAY':
      return ar ? 'مقالي' : 'Essay';
  }
}

function makeBlankQuestion(type: ExamQuestionType, idx: number, withCode = false): AdminExamQuestion {
  const id = `q-${Date.now().toString(36)}-${idx + 1}`;
  const base: AdminExamQuestion = {
    id,
    type,
    titleAr: withCode ? 'ما ناتج تنفيذ الكود التالي؟' : '',
    titleEn: withCode ? 'What is the output of this code?' : '',
    points: withCode ? 2 : 1,
    ...(withCode
      ? {
          codeSnippet: {
            language: 'javascript' as ExamCodeLanguage,
            code: 'let x = 5;\nconsole.log(x * 2);',
          },
        }
      : {}),
  };
  switch (type) {
    case 'SINGLE_CHOICE':
      return {
        ...base,
        choices: withCode
          ? [
              { id: 'a', textAr: '5', textEn: '5' },
              { id: 'b', textAr: '10', textEn: '10' },
              { id: 'c', textAr: '15', textEn: '15' },
              { id: 'd', textAr: 'Error', textEn: 'Error' },
            ]
          : [
              { id: 'a', textAr: 'اختيار 1', textEn: 'Option 1' },
              { id: 'b', textAr: 'اختيار 2', textEn: 'Option 2' },
            ],
        correctChoiceId: withCode ? 'b' : 'a',
      };
    case 'TRUE_FALSE':
      return { ...base, correctBool: true };
    case 'MULTI_SELECT':
      return {
        ...base,
        choices: [
          { id: 'a', textAr: 'اختيار 1', textEn: 'Option 1' },
          { id: 'b', textAr: 'اختيار 2', textEn: 'Option 2' },
        ],
        correctChoiceIds: ['a'],
        partialCredit: true,
      };
    case 'SHORT_ANSWER':
      return {
        ...base,
        acceptedAnswers: [''],
        caseSensitive: false,
        normalizeArabicDigits: true,
      };
    case 'ORDERING':
      return {
        ...base,
        items: [
          { id: 'i1', textAr: 'الخطوة الأولى', textEn: 'Step 1' },
          { id: 'i2', textAr: 'الخطوة الثانية', textEn: 'Step 2' },
        ],
        correctOrder: ['i1', 'i2'],
        partialCredit: true,
      };
    case 'MATCHING':
      return {
        ...base,
        pairs: [
          { id: 'p1', leftAr: 'عنصر 1', leftEn: 'Item 1', rightAr: 'مقابل 1', rightEn: 'Match 1' },
          { id: 'p2', leftAr: 'عنصر 2', leftEn: 'Item 2', rightAr: 'مقابل 2', rightEn: 'Match 2' },
        ],
        partialCredit: true,
      };
    case 'ESSAY':
      return { ...base, modelAnswer: '' };
  }
}

const SAMPLE_JSON_TEMPLATE = JSON.stringify(
  {
    questions: [
      {
        type: 'SINGLE_CHOICE',
        points: 2,
        titleAr: 'ما ناتج تنفيذ الكود التالي؟',
        titleEn: 'What is the output of this code?',
        codeSnippet: {
          language: 'javascript',
          code: 'let x = 5;\nif (x > 3) {\n  console.log(x * 2);\n} else {\n  console.log(x);\n}',
        },
        options: ['5', '10', '3', 'Error'],
        correctAnswer: 1,
        explanationAr: 'الشرط x > 3 صحيح لذلك يُطبع 5 * 2 = 10',
      },
      {
        type: 'TRUE_FALSE',
        points: 1,
        titleAr: 'في JavaScript نستخدم === للمقارنة في القيمة والنوع معاً.',
        titleEn: 'In JavaScript, === checks both value and type.',
        correctBool: true,
      },
      {
        type: 'SHORT_ANSWER',
        points: 2,
        titleAr: 'اكتب ناتج جمع 15 + 25',
        titleEn: 'Write the sum of 15 + 25',
        acceptedAnswers: ['40'],
      },
      {
        type: 'ESSAY',
        points: 3,
        titleAr: 'اشرح الفرق بين = و == في البرمجة.',
        titleEn: 'Explain the difference between = and ==.',
        modelAnswer: '= للتخصيص و == للمقارنة',
      },
    ],
  },
  null,
  2,
);

export function AdminExamsPage(): JSX.Element {
  const { lang } = useLang();
  const ar = lang === 'ar';
  const label = (a: string, e: string) => (ar ? a : e);

  const [view, setView] = useState<ViewMode>('list');
  const [editorTab, setEditorTab] = useState<EditorTab>('details');
  const [resultsTab, setResultsTab] = useState<ResultsTab>('honor');
  const [attemptFilter, setAttemptFilter] = useState<AttemptFilter>('ALL');
  const [exams, setExams] = useState<AdminExamListItem[]>([]);
  const [courses, setCourses] = useState<PublicCourse[]>([]);
  const [packages, setPackages] = useState<SchoolPackage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  // Editor state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [slug, setSlug] = useState('');
  const [titleAr, setTitleAr] = useState('');
  const [titleEn, setTitleEn] = useState('');
  const [descriptionAr, setDescriptionAr] = useState('');
  const [descriptionEn, setDescriptionEn] = useState('');
  const [instructionsAr, setInstructionsAr] = useState('');
  const [instructionsEn, setInstructionsEn] = useState('');
  const [grade, setGrade] = useState('FIRST_SECONDARY');
  const [requireGradeMatch, setRequireGradeMatch] = useState(true);
  const [startsAt, setStartsAt] = useState(() => toLocalInput(new Date(Date.now() - 5 * 60_000)));
  const [endsAt, setEndsAt] = useState(() => toLocalInput(new Date(Date.now() + 7 * 86_400_000)));
  const [durationMinutes, setDurationMinutes] = useState(40);
  const [maxAttempts, setMaxAttempts] = useState(1);
  const [passingScorePercent, setPassingScorePercent] = useState(50);
  const [shuffleQuestions, setShuffleQuestions] = useState(true);
  const [shuffleChoices, setShuffleChoices] = useState(true);
  const [resultReleaseMode, setResultReleaseMode] = useState<ExamResultReleaseMode>('IMMEDIATE');
  const [resultsReleaseAt, setResultsReleaseAt] = useState('');
  const [showCorrectAnswers, setShowCorrectAnswers] = useState(true);
  const [showExplanations, setShowExplanations] = useState(true);
  const [leaderboardPublic, setLeaderboardPublic] = useState(false);
  const [leaderboardLimit, setLeaderboardLimit] = useState(10);
  const [accessMode, setAccessMode] = useState<ExamAccessMode>('OPEN_FOR_GRADE');
  const [pricingMode, setPricingMode] = useState<ExamPricingMode>('FREE');
  const [priceEgp, setPriceEgp] = useState('0');
  const [linkedCourseIds, setLinkedCourseIds] = useState<string[]>([]);
  const [linkedPackageIds, setLinkedPackageIds] = useState<string[]>([]);
  const [questions, setQuestions] = useState<AdminExamQuestion[]>([
    makeBlankQuestion('SINGLE_CHOICE', 0),
  ]);
  const [expandedQIds, setExpandedQIds] = useState<Set<string>>(() => new Set());
  const [jsonModalOpen, setJsonModalOpen] = useState(false);
  const [jsonText, setJsonText] = useState(SAMPLE_JSON_TEMPLATE);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  // Results & Grading state
  const [resultsExamId, setResultsExamId] = useState<string | null>(null);
  const [leaderboard, setLeaderboard] = useState<ExamLeaderboard | null>(null);
  const [attemptsData, setAttemptsData] = useState<{
    summary: {
      totalAttempts: number;
      gradedCount: number;
      pendingReviewCount: number;
      inProgressCount: number;
      autoSubmittedCount: number;
      averageScorePercent: number | null;
      passRatePercent: number | null;
    };
    attempts: AdminExamAttemptRow[];
  } | null>(null);
  const [reviewingAttempt, setReviewingAttempt] = useState<AdminExamAttemptDetail | null>(null);
  const [essayGrades, setEssayGrades] = useState<Record<string, { earnedPoints: string; feedbackAr: string }>>({});

  // Close JSON modal on Escape
  useEffect(() => {
    if (!jsonModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) setJsonModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [jsonModalOpen, busy]);

  const loadList = async () => {
    setLoading(true);
    setError('');
    try {
      const [list, cList, pList] = await Promise.all([
        adminListExams(),
        fetchPublicCourses().catch(() => [] as PublicCourse[]),
        publicPackages().catch(() => [] as SchoolPackage[]),
      ]);
      setExams(list);
      setCourses(cList);
      setPackages(pList);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : label('تعذّر تحميل الامتحانات.', 'Failed to load exams.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadList();
  }, []);

  const totalPoints = useMemo(
    () => questions.reduce((sum, q) => sum + Number(q.points || 0), 0),
    [questions],
  );

  const listStats = useMemo(() => {
    let published = 0;
    let drafts = 0;
    let pendingEssays = 0;
    for (const ex of exams) {
      if (ex.status === 'PUBLISHED') published += 1;
      if (ex.status === 'DRAFT') drafts += 1;
      pendingEssays += ex.pendingReviewCount;
    }
    return { total: exams.length, published, drafts, pendingEssays };
  }, [exams]);

  const filteredAttempts = useMemo(() => {
    if (!attemptsData) return [];
    if (attemptFilter === 'ALL') return attemptsData.attempts;
    return attemptsData.attempts.filter((a) => a.state === attemptFilter);
  }, [attemptsData, attemptFilter]);

  function openCreate() {
    const firstQ = makeBlankQuestion('SINGLE_CHOICE', 0);
    setEditingId(null);
    setSlug('');
    setTitleAr('');
    setTitleEn('');
    setDescriptionAr('');
    setDescriptionEn('');
    setInstructionsAr('');
    setInstructionsEn('');
    setGrade('FIRST_SECONDARY');
    setRequireGradeMatch(true);
    setStartsAt(toLocalInput(new Date(Date.now() - 5 * 60_000)));
    setEndsAt(toLocalInput(new Date(Date.now() + 7 * 86_400_000)));
    setDurationMinutes(40);
    setMaxAttempts(1);
    setPassingScorePercent(50);
    setShuffleQuestions(true);
    setShuffleChoices(true);
    setResultReleaseMode('IMMEDIATE');
    setResultsReleaseAt('');
    setShowCorrectAnswers(true);
    setShowExplanations(true);
    setLeaderboardPublic(false);
    setLeaderboardLimit(10);
    setAccessMode('OPEN_FOR_GRADE');
    setPricingMode('FREE');
    setPriceEgp('0');
    setLinkedCourseIds([]);
    setLinkedPackageIds([]);
    setQuestions([firstQ]);
    setExpandedQIds(new Set([firstQ.id]));
    setEditorTab('details');
    setNotice('');
    setError('');
    setView('editor');
  }

  async function openEdit(id: string) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const d = await adminGetExam(id);
      const qList = d.content.questions.length ? d.content.questions : [makeBlankQuestion('SINGLE_CHOICE', 0)];
      setEditingId(d.id);
      setSlug(d.slug);
      setTitleAr(d.titleAr);
      setTitleEn(d.titleEn);
      setDescriptionAr(d.descriptionAr);
      setDescriptionEn(d.descriptionEn);
      setInstructionsAr(d.instructionsAr);
      setInstructionsEn(d.instructionsEn);
      setGrade(d.grade ?? '');
      setRequireGradeMatch(d.requireGradeMatch);
      setStartsAt(toLocalInput(d.startsAt));
      setEndsAt(toLocalInput(d.endsAt));
      setDurationMinutes(d.durationMinutes);
      setMaxAttempts(d.maxAttempts);
      setPassingScorePercent(d.passingScorePercent);
      setShuffleQuestions(d.shuffleQuestions);
      setShuffleChoices(d.shuffleChoices);
      setResultReleaseMode(d.resultReleaseMode);
      setResultsReleaseAt(d.resultsReleaseAt ? toLocalInput(d.resultsReleaseAt) : '');
      setShowCorrectAnswers(d.showCorrectAnswers);
      setShowExplanations(d.showExplanations);
      setLeaderboardPublic(d.leaderboardPublic);
      setLeaderboardLimit(d.leaderboardLimit);
      setAccessMode(d.accessMode);
      setPricingMode(d.pricingMode);
      setPriceEgp(String(d.pricePiastres / 100));
      setLinkedCourseIds(d.linkedCourses.map((c) => c.id));
      setLinkedPackageIds(d.linkedPackages.map((p) => p.id));
      setQuestions(qList);
      setExpandedQIds(new Set(qList[0] ? [qList[0].id] : []));
      setEditorTab('details');
      setView('editor');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : label('تعذّر فتح الامتحان.', 'Could not open exam.'));
    } finally {
      setBusy(false);
    }
  }

  function addQuestion(type: ExamQuestionType, withCode = false) {
    const next = makeBlankQuestion(type, questions.length, withCode);
    setQuestions((prev) => [...prev, next]);
    setExpandedQIds((prev) => {
      const copy = new Set(prev);
      copy.add(next.id);
      return copy;
    });
  }

  function moveQuestion(idx: number, delta: number) {
    const target = idx + delta;
    if (target < 0 || target >= questions.length) return;
    setQuestions((prev) => {
      const next = [...prev];
      const tmp = next[idx]!;
      next[idx] = next[target]!;
      next[target] = tmp;
      return next;
    });
  }

  function toggleExpand(id: string) {
    setExpandedQIds((prev) => {
      const copy = new Set(prev);
      if (copy.has(id)) copy.delete(id);
      else copy.add(id);
      return copy;
    });
  }

  async function handleSave(publishAfter = false) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const payload = {
        slug: slug.trim() || undefined,
        titleAr,
        titleEn: titleEn || titleAr,
        descriptionAr: descriptionAr || titleAr,
        descriptionEn: descriptionEn || titleEn || titleAr,
        instructionsAr,
        instructionsEn,
        grade: grade || null,
        requireGradeMatch,
        startsAt: new Date(startsAt).toISOString(),
        endsAt: new Date(endsAt).toISOString(),
        durationMinutes: Number(durationMinutes),
        maxAttempts: Number(maxAttempts),
        passingScorePercent: Number(passingScorePercent),
        shuffleQuestions,
        shuffleChoices,
        resultReleaseMode,
        resultsReleaseAt:
          resultReleaseMode === 'SCHEDULED' && resultsReleaseAt
            ? new Date(resultsReleaseAt).toISOString()
            : null,
        showCorrectAnswers,
        showExplanations,
        leaderboardPublic,
        leaderboardLimit: Number(leaderboardLimit),
        accessMode,
        pricingMode,
        pricePiastres: pricingMode === 'PAID' ? Math.round(Number(priceEgp || 0) * 100) : 0,
        linkedCourseIds,
        linkedPackageIds,
        content: { questions },
      };
      const saved = await adminSaveExam(editingId, payload);
      setEditingId(saved.id);
      if (publishAfter) {
        await adminPublishExam(saved.id);
        setNotice(label('تم حفظ الامتحان الشامل ونشره بنجاح!', 'Exam saved and published!'));
      } else {
        setNotice(label('تم حفظ المسودة بنجاح.', 'Draft saved successfully.'));
      }
      await loadList();
      if (publishAfter) setView('list');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : label('تعذّر حفظ الامتحان.', 'Could not save exam.'));
    } finally {
      setBusy(false);
    }
  }

  async function openResults(examId: string) {
    setBusy(true);
    setError('');
    setReviewingAttempt(null);
    setResultsExamId(examId);
    try {
      const [lb, att] = await Promise.all([
        adminGetExamLeaderboard(examId),
        adminListExamAttempts(examId),
      ]);
      setLeaderboard(lb);
      setAttemptsData(att);
      setView('results');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : label('تعذّر تحميل النتائج.', 'Could not load results.'));
    } finally {
      setBusy(false);
    }
  }

  async function openAttemptReview(examId: string, attemptId: string) {
    setBusy(true);
    setError('');
    try {
      const detail = await adminGetExamAttemptDetail(examId, attemptId);
      setReviewingAttempt(detail);
      const initGrades: Record<string, { earnedPoints: string; feedbackAr: string }> = {};
      for (const q of detail.content.questions) {
        if (q.type === 'ESSAY') {
          const gr = detail.result?.questions.find((x) => x.questionId === q.id);
          initGrades[q.id] = {
            earnedPoints: gr?.earnedPoints !== null && gr?.earnedPoints !== undefined ? String(gr.earnedPoints) : String(q.points),
            feedbackAr: gr?.feedbackAr ?? '',
          };
        }
      }
      setEssayGrades(initGrades);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : label('تعذّر فتح محاولة الطالب.', 'Failed to load attempt.'));
    } finally {
      setBusy(false);
    }
  }

  async function submitEssayGrades() {
    if (!reviewingAttempt || !resultsExamId) return;
    setBusy(true);
    setError('');
    try {
      const reviews = Object.entries(essayGrades).map(([questionId, val]) => ({
        questionId,
        earnedPoints: Number(val.earnedPoints || 0),
        feedbackAr: val.feedbackAr,
      }));
      await adminReviewExamAttempt(resultsExamId, reviewingAttempt.id, reviews);
      setNotice(label('تم اعتماد الدرجة وتحديث لوحة الشرف!', 'Grade saved and Honor Roll updated!'));
      setReviewingAttempt(null);
      await openResults(resultsExamId);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : label('فشل اعتماد الدرجة.', 'Failed to save grades.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleImportJson() {
    setBusy(true);
    setError('');
    try {
      const parsedObj = JSON.parse(jsonText) as Record<string, unknown>;
      const res = await adminImportExamJson(parsedObj);
      setQuestions(res.content.questions);
      setExpandedQIds(new Set(res.content.questions[0] ? [res.content.questions[0].id] : []));
      setJsonModalOpen(false);
      setEditorTab('questions');
      setNotice(
        label(
          `تم استيراد ${res.questionCount} سؤال بنجاح! راجعهم واضغط حفظ.`,
          `Imported ${res.questionCount} questions! Review and save.`,
        ),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : label('ملف JSON غير صالح.', 'Invalid JSON payload.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main id="main" className="py-6 sm:py-8">
      <Container>
        <div className="mx-auto max-w-6xl space-y-6 text-start">
          {/* Executive Header */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-admin-border pb-5">
            <div>
              <h1 className="flex items-center gap-2.5 text-2xl font-black text-ink">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-admin-border bg-admin-surface text-admin">
                  <IconAward size={20} />
                </span>
                <span>{label('إدارة الامتحانات الشاملة', 'Comprehensive Exams')}</span>
              </h1>
              <p className="mt-1.5 text-sm text-muted">
                {label(
                  'تظهر الامتحانات المنشورة مباشرة داخل صفحة الكورسات مع تحكم كامل في التوقيت، الأسئلة، التسعير، ولوحة الشرف.',
                  'Published exams appear inside the Courses catalog with full scheduling, question bank, pricing, and Honor Roll controls.',
                )}
              </p>
            </div>
            {view === 'list' ? (
              <Button variant="admin" onClick={openCreate}>
                <IconPlus size={16} />
                <span>{label('إنشاء امتحان شامل جديد', 'New comprehensive exam')}</span>
              </Button>
            ) : (
              <Button variant="secondary" size="sm" onClick={() => setView('list')}>
                {label('رجوع لقائمة الامتحانات', 'Back to exams list')}
              </Button>
            )}
          </div>

          {error ? <Notice kind="error">{error}</Notice> : null}
          {notice ? <Notice kind="success">{notice}</Notice> : null}

          {loading && view === 'list' ? (
            <Loading text={label('جاري التحميل…', 'Loading…')} />
          ) : view === 'list' ? (
            <div className="space-y-5">
              {/* Compact KPI Strip */}
              {exams.length > 0 ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl border border-admin-border bg-admin-surface p-4">
                    <p className="text-xs font-semibold text-muted">{label('إجمالي الامتحانات', 'Total exams')}</p>
                    <p className="mt-1 text-2xl font-black tabular-nums text-ink">{listStats.total}</p>
                  </div>
                  <div className="rounded-xl border border-admin-border bg-admin-surface p-4">
                    <p className="text-xs font-semibold text-muted">{label('منشورة', 'Published')}</p>
                    <p className="mt-1 text-2xl font-black tabular-nums text-success-fg">{listStats.published}</p>
                  </div>
                  <div className="rounded-xl border border-admin-border bg-admin-surface p-4">
                    <p className="text-xs font-semibold text-muted">{label('مسودات', 'Drafts')}</p>
                    <p className="mt-1 text-2xl font-black tabular-nums text-muted">{listStats.drafts}</p>
                  </div>
                  <div className="rounded-xl border border-admin-border bg-admin-surface p-4">
                    <p className="text-xs font-semibold text-muted">{label('مقاليات بانتظار التصحيح', 'Pending essays')}</p>
                    <p className="mt-1 text-2xl font-black tabular-nums text-pending-fg">{listStats.pendingEssays}</p>
                  </div>
                </div>
              ) : null}

              {exams.length === 0 ? (
                <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-admin-border bg-admin-surface p-10 text-center">
                  <p className="text-sm text-muted">
                    {label('لا توجد امتحانات شاملة بعد. ابدأ بإنشاء أول امتحان!', 'No exams yet. Create your first one!')}
                  </p>
                  <Button variant="admin" size="sm" onClick={openCreate}>
                    <IconPlus size={15} />
                    <span>{label('إنشاء أول امتحان شامل', 'Create first exam')}</span>
                  </Button>
                </div>
              ) : (
                <div className="space-y-3.5">
                  {exams.map((ex) => {
                    const statusCls =
                      ex.status === 'PUBLISHED'
                        ? 'border-success-fg/35 bg-success-bg text-success-fg'
                        : ex.status === 'ARCHIVED'
                          ? 'border-border-strong bg-elevated text-muted'
                          : 'border-pending-fg/35 bg-pending-bg text-pending-fg';
                    return (
                      <div
                        key={ex.id}
                        className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-admin-border bg-surface p-5 shadow-rest transition-colors hover:border-border-strong"
                      >
                        <div className="min-w-0 flex-1 space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${statusCls}`}>
                              {ex.status === 'PUBLISHED'
                                ? label('منشور', 'Published')
                                : ex.status === 'ARCHIVED'
                                  ? label('مؤرشف', 'Archived')
                                  : label('مسودة', 'Draft')}
                            </span>
                            <span className="rounded-full border border-border bg-elevated px-2.5 py-0.5 text-[11px] font-bold text-ink">
                              {ex.phase}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                                ex.leaderboardPublic
                                  ? 'border-success-fg/30 bg-success-bg/60 text-success-fg'
                                  : 'border-border bg-elevated text-muted'
                              }`}
                            >
                              {ex.leaderboardPublic ? <IconEye size={12} /> : <IconEyeOff size={12} />}
                              {ex.leaderboardPublic
                                ? label('لوحة الشرف: عامة', 'Honor Roll: Public')
                                : label('لوحة الشرف: للأدمن فقط', 'Honor Roll: Admin only')}
                            </span>
                            {ex.pricingMode === 'PAID' ? (
                              <span className="rounded-full border border-primary-strong/30 bg-selected px-2.5 py-0.5 text-[11px] font-bold text-primary-strong">
                                {formatEgp(ex.pricePiastres, lang)}
                              </span>
                            ) : null}
                          </div>
                          <h2 className="text-lg font-extrabold text-ink">{ar ? ex.titleAr : ex.titleEn}</h2>
                          <p className="text-xs font-medium tabular-nums text-muted">
                            {ex.questionCount} {label('سؤال', 'Q')} · {ex.totalPoints} {label('درجة', 'pts')} ·{' '}
                            {ex.durationMinutes} {label('دقيقة', 'min')} · {ex.attemptCount}{' '}
                            {label('محاولة', 'attempts')}
                            {ex.pendingReviewCount > 0 ? (
                              <span className="ms-2 font-bold text-pending-fg">
                                · {ex.pendingReviewCount} {label('بانتظار التصحيح', 'pending review')}
                              </span>
                            ) : null}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <Button size="sm" variant="secondary" onClick={() => void openResults(ex.id)}>
                            <IconTrophy size={14} />
                            <span>{label('النتائج ولوحة الشرف', 'Results')}</span>
                          </Button>
                          <Button size="sm" variant="secondary" onClick={() => void openEdit(ex.id)}>
                            {label('تعديل', 'Edit')}
                          </Button>
                          {ex.status === 'PUBLISHED' ? (
                            <>
                              <a
                                href={publicHref(`#/exam/${encodeURIComponent(ex.slug)}`, lang)}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex min-h-[44px] items-center rounded-control border border-border-strong bg-elevated px-3.5 text-xs font-bold text-ink no-underline transition-colors hover:border-primary-strong"
                              >
                                {label('معاينة', 'Preview')}
                              </a>
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() =>
                                  void adminArchiveExam(ex.id).then(() => {
                                    setNotice(label('تم أرشفة الامتحان.', 'Exam archived.'));
                                    return loadList();
                                  })
                                }
                              >
                                {label('أرشفة', 'Archive')}
                              </Button>
                            </>
                          ) : (
                            <Button
                              size="sm"
                              variant="admin"
                              onClick={() =>
                                void adminPublishExam(ex.id)
                                  .then(() => {
                                    setNotice(label('تم نشر الامتحان!', 'Exam published!'));
                                    return loadList();
                                  })
                                  .catch((e) => setError(e instanceof ApiError ? e.message : String(e)))
                              }
                            >
                              {label('نشر', 'Publish')}
                            </Button>
                          )}
                          {ex.attemptCount === 0 && ex.entitlementCount === 0 ? (
                            pendingDeleteId === ex.id ? (
                              <div className="flex items-center gap-1.5">
                                <Button
                                  size="sm"
                                  variant="danger"
                                  disabled={busy}
                                  onClick={() => {
                                    setPendingDeleteId(null);
                                    void adminDeleteExam(ex.id).then(() => {
                                      setNotice(label('تم حذف الامتحان.', 'Exam deleted.'));
                                      return loadList();
                                    });
                                  }}
                                >
                                  {label('تأكيد الحذف؟', 'Confirm delete?')}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => setPendingDeleteId(null)}
                                >
                                  {label('إلغاء', 'Cancel')}
                                </Button>
                              </div>
                            ) : (
                              <Button
                                size="sm"
                                variant="danger"
                                aria-label={label('حذف الامتحان', 'Delete exam')}
                                onClick={() => setPendingDeleteId(ex.id)}
                              >
                                <IconTrash size={14} />
                              </Button>
                            )
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : view === 'editor' ? (
            <div className="space-y-5">
              {/* Sticky Editor Action Bar */}
              <div className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-admin-border bg-surface/95 px-4 py-3 shadow-rest backdrop-blur-md">
                <div className="min-w-0">
                  <p className="truncate text-sm font-extrabold text-ink">
                    {titleAr || label('امتحان شامل جديد', 'New comprehensive exam')}
                  </p>
                  <p className="text-xs font-semibold tabular-nums text-muted">
                    {questions.length} {label('سؤال', 'questions')} · {totalPoints} {label('درجة', 'points')}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" disabled={busy} onClick={() => void handleSave(false)}>
                    {label('حفظ كمسودة', 'Save draft')}
                  </Button>
                  <Button size="sm" variant="admin" disabled={busy} onClick={() => void handleSave(true)}>
                    <IconCheck size={15} />
                    <span>{label('حفظ ونشر', 'Save & publish')}</span>
                  </Button>
                </div>
              </div>

              {/* 3-Tab Editor Navigation */}
              <div
                role="tablist"
                aria-label={label('أقسام محرر الامتحان', 'Exam editor sections')}
                className="flex flex-wrap gap-2 rounded-2xl border border-admin-border bg-admin-surface p-1.5"
              >
                {[
                  { id: 'details' as const, label: label('1. البيانات والتوقيت', '1. Details & schedule') },
                  { id: 'access' as const, label: label('2. الصلاحيات والتسعير ولوحة الشرف', '2. Access, pricing & Honor Roll') },
                  {
                    id: 'questions' as const,
                    label: label(`3. بنك الأسئلة (${questions.length})`, `3. Questions (${questions.length})`),
                  },
                ].map((tab) => {
                  const active = editorTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setEditorTab(tab.id)}
                      className={`min-h-[42px] flex-1 cursor-pointer rounded-xl px-4 text-xs font-extrabold transition-[background-color,color,border-color] sm:text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${
                        active
                          ? 'bg-admin-selected text-ink shadow-rest ring-1 ring-admin-border'
                          : 'text-muted hover:text-ink'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {/* Tab 1: Details & Schedule */}
              {editorTab === 'details' ? (
                <div className="space-y-4 rounded-2xl border border-admin-border bg-surface p-5 shadow-rest sm:p-6">
                  <h2 className="text-lg font-extrabold text-ink">{label('البيانات الأساسية والجدول الزمني', 'Details & schedule')}</h2>
                  <div className="grid gap-4 md:grid-cols-2">
                    <label className="block">
                      <span className="text-sm font-semibold text-ink">{label('العنوان بالعربية *', 'Title (AR) *')}</span>
                      <input className={`${textInputClassName(false)} mt-1.5`} value={titleAr} onChange={(e) => setTitleAr(e.target.value)} />
                    </label>
                    <label className="block">
                      <span className="text-sm font-semibold text-ink">{label('العنوان بالإنجليزية', 'Title (EN)')}</span>
                      <input dir="ltr" className={`${textInputClassName(false)} mt-1.5`} value={titleEn} onChange={(e) => setTitleEn(e.target.value)} />
                    </label>
                    <label className="block">
                      <span className="text-sm font-semibold text-ink">{label('الرابط (Slug)', 'Slug')}</span>
                      <input dir="ltr" placeholder="midterm-programming-1" className={`${textInputClassName(false)} mt-1.5`} value={slug} onChange={(e) => setSlug(e.target.value)} />
                    </label>
                    <label className="block">
                      <span className="text-sm font-semibold text-ink">{label('الصف الدراسي', 'Grade')}</span>
                      <select className={`${textInputClassName(false)} mt-1.5`} value={grade} onChange={(e) => setGrade(e.target.value)}>
                        <option value="">{label('كل الصفوف', 'All grades')}</option>
                        <option value="FIRST_SECONDARY">{label('الصف الأول الثانوي', '1st Secondary')}</option>
                        <option value="SECOND_SECONDARY">{label('الصف الثاني الثانوي', '2nd Secondary')}</option>
                        <option value="THIRD_SECONDARY">{label('الصف الثالث الثانوي', '3rd Secondary')}</option>
                      </select>
                    </label>
                    <label className="block md:col-span-2">
                      <span className="text-sm font-semibold text-ink">{label('الوصف', 'Description')}</span>
                      <textarea rows={2} className={`${textInputClassName(false)} mt-1.5`} value={descriptionAr} onChange={(e) => setDescriptionAr(e.target.value)} />
                    </label>
                    <label className="block md:col-span-2">
                      <span className="text-sm font-semibold text-ink">{label('تعليمات الامتحان (اختياري)', 'Instructions (optional)')}</span>
                      <textarea rows={2} className={`${textInputClassName(false)} mt-1.5`} value={instructionsAr} onChange={(e) => setInstructionsAr(e.target.value)} />
                    </label>
                    <label className="block">
                      <span className="text-sm font-semibold text-ink">{label('وقت البداية *', 'Starts at *')}</span>
                      <input type="datetime-local" className={`${textInputClassName(false)} mt-1.5`} value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
                    </label>
                    <label className="block">
                      <span className="text-sm font-semibold text-ink">{label('وقت النهاية *', 'Ends at *')}</span>
                      <input type="datetime-local" className={`${textInputClassName(false)} mt-1.5`} value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
                    </label>
                    <label className="block">
                      <span className="text-sm font-semibold text-ink">{label('مدة الحل (بالدقائق) *', 'Duration (min) *')}</span>
                      <input type="number" min={1} max={480} className={`${textInputClassName(false)} mt-1.5`} value={durationMinutes} onChange={(e) => setDurationMinutes(Number(e.target.value))} />
                    </label>
                    <label className="block">
                      <span className="text-sm font-semibold text-ink">{label('المحاولات المسموحة', 'Max attempts')}</span>
                      <input type="number" min={1} max={20} className={`${textInputClassName(false)} mt-1.5`} value={maxAttempts} onChange={(e) => setMaxAttempts(Number(e.target.value))} />
                    </label>
                    <label className="block">
                      <span className="text-sm font-semibold text-ink">{label('نسبة النجاح (%)', 'Passing score (%)')}</span>
                      <input type="number" min={0} max={100} className={`${textInputClassName(false)} mt-1.5`} value={passingScorePercent} onChange={(e) => setPassingScorePercent(Number(e.target.value))} />
                    </label>
                    <label className="block">
                      <span className="text-sm font-semibold text-ink">{label('ظهور النتيجة', 'Results release')}</span>
                      <select className={`${textInputClassName(false)} mt-1.5`} value={resultReleaseMode} onChange={(e) => setResultReleaseMode(e.target.value as ExamResultReleaseMode)}>
                        <option value="IMMEDIATE">{label('فوري بعد التسليم', 'Immediate')}</option>
                        <option value="AFTER_END">{label('بعد إغلاق الامتحان', 'After exam ends')}</option>
                        <option value="SCHEDULED">{label('في موعد محدد', 'Scheduled date')}</option>
                      </select>
                    </label>
                    {resultReleaseMode === 'SCHEDULED' ? (
                      <label className="block md:col-span-2">
                        <span className="text-sm font-semibold text-ink">{label('موعد ظهور النتيجة', 'Release at')}</span>
                        <input type="datetime-local" className={`${textInputClassName(false)} mt-1.5`} value={resultsReleaseAt} onChange={(e) => setResultsReleaseAt(e.target.value)} />
                      </label>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {/* Tab 2: Access, Pricing & Honor Roll */}
              {editorTab === 'access' ? (
                <div className="space-y-5 rounded-2xl border border-admin-border bg-surface p-5 shadow-rest sm:p-6">
                  <h2 className="text-lg font-extrabold text-ink">{label('الصلاحيات، التسعير، ولوحة الشرف', 'Access, pricing & Honor Roll')}</h2>
                  <div className="grid gap-4 md:grid-cols-3">
                    <label className="block">
                      <span className="text-sm font-semibold text-ink">{label('من يدخل الامتحان؟', 'Access mode')}</span>
                      <select className={`${textInputClassName(false)} mt-1.5`} value={accessMode} onChange={(e) => setAccessMode(e.target.value as ExamAccessMode)}>
                        <option value="OPEN_FOR_GRADE">{label('أي طالب في الصف', 'Open for grade')}</option>
                        <option value="LINKED_COURSES">{label('مشتركو كورسات محددة', 'Linked courses only')}</option>
                        <option value="LINKED_PACKAGES">{label('مشتركو باقات محددة', 'Linked packages only')}</option>
                        <option value="HYBRID">{label('مجاني للمشتركين / مدفوع للباقي', 'Free for subscribers / Paid others')}</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-sm font-semibold text-ink">{label('التسعير', 'Pricing')}</span>
                      <select className={`${textInputClassName(false)} mt-1.5`} value={pricingMode} onChange={(e) => setPricingMode(e.target.value as ExamPricingMode)}>
                        <option value="FREE">{label('مجاني', 'Free')}</option>
                        <option value="PAID">{label('مدفوع (محفظة / كوبون)', 'Paid (wallet / coupon)')}</option>
                      </select>
                    </label>
                    {pricingMode === 'PAID' ? (
                      <label className="block">
                        <span className="text-sm font-semibold text-ink">{label('السعر بالجنيه (EGP)', 'Price (EGP)')}</span>
                        <input type="number" min={0} step="0.5" className={`${textInputClassName(false)} mt-1.5`} value={priceEgp} onChange={(e) => setPriceEgp(e.target.value)} />
                      </label>
                    ) : null}
                  </div>

                  {(accessMode === 'LINKED_COURSES' || accessMode === 'HYBRID') && courses.length > 0 ? (
                    <div className="space-y-2">
                      <span className="text-sm font-semibold text-ink">{label('الكورسات المرتبطة', 'Linked courses')}</span>
                      <div className="flex flex-wrap gap-2">
                        {courses.map((c) => {
                          const active = linkedCourseIds.includes(c.id);
                          return (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() =>
                                setLinkedCourseIds((prev) =>
                                  active ? prev.filter((x) => x !== c.id) : [...prev, c.id],
                                )
                              }
                              className={`min-h-[38px] cursor-pointer rounded-full border px-3.5 text-xs font-bold transition-colors ${
                                active
                                  ? 'border-primary-strong bg-selected text-primary-strong'
                                  : 'border-border bg-elevated text-muted hover:text-ink'
                              }`}
                            >
                              {ar ? c.titleAr : c.titleEn}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}

                  {(accessMode === 'LINKED_PACKAGES' || accessMode === 'HYBRID') && packages.length > 0 ? (
                    <div className="space-y-2">
                      <span className="text-sm font-semibold text-ink">{label('الباقات المرتبطة', 'Linked packages')}</span>
                      <div className="flex flex-wrap gap-2">
                        {packages.map((p) => {
                          const active = linkedPackageIds.includes(p.id);
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() =>
                                setLinkedPackageIds((prev) =>
                                  active ? prev.filter((x) => x !== p.id) : [...prev, p.id],
                                )
                              }
                              className={`min-h-[38px] cursor-pointer rounded-full border px-3.5 text-xs font-bold transition-colors ${
                                active
                                  ? 'border-primary-strong bg-selected text-primary-strong'
                                  : 'border-border bg-elevated text-muted hover:text-ink'
                              }`}
                            >
                              {ar ? p.titleAr : p.titleEn}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}

                  <div className="grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
                    {[
                      { checked: requireGradeMatch, set: setRequireGradeMatch, txt: label('التحقق من تطابق الصف الدراسي', 'Require grade match') },
                      { checked: shuffleQuestions, set: setShuffleQuestions, txt: label('خلط ترتيب الأسئلة لكل طالب', 'Shuffle questions') },
                      { checked: shuffleChoices, set: setShuffleChoices, txt: label('خلط ترتيب الاختيارات', 'Shuffle choices') },
                      { checked: showCorrectAnswers, set: setShowCorrectAnswers, txt: label('إظهار الإجابات الصحيحة بعد الإعلان', 'Show correct answers') },
                    ].map((opt) => (
                      <label
                        key={opt.txt}
                        className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-border bg-elevated/60 p-3 text-sm font-semibold text-ink"
                      >
                        <input
                          type="checkbox"
                          checked={opt.checked}
                          onChange={(e) => opt.set(e.target.checked)}
                        />
                        <span>{opt.txt}</span>
                      </label>
                    ))}
                  </div>

                  {/* Honor Roll dedicated box */}
                  <div className="space-y-3 rounded-xl border border-admin-border bg-admin-surface p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-2 text-sm font-extrabold text-ink">
                        <IconTrophy size={18} className="text-admin" />
                        <span>{label('إعدادات لوحة الشرف', 'Honor Roll settings')}</span>
                      </span>
                      <span className="text-xs font-bold text-muted">
                        {leaderboardPublic
                          ? label('ظاهرة للطلاب والزوار', 'Public')
                          : label('للأدمن فقط (الافتراضي)', 'Admin only (default)')}
                      </span>
                    </div>
                    <label className="flex cursor-pointer items-center gap-2.5 text-sm font-semibold text-ink">
                      <input
                        type="checkbox"
                        checked={leaderboardPublic}
                        onChange={(e) => setLeaderboardPublic(e.target.checked)}
                      />
                      <span>
                        {label(
                          'السماح بعرض لوحة الشرف للطلاب والزوار في صفحة الامتحان',
                          'Show Honor Roll publicly on the exam page',
                        )}
                      </span>
                    </label>
                    <label className="block max-w-xs">
                      <span className="text-xs font-semibold text-muted">{label('عدد الأوائل المعروضين', 'Top students limit')}</span>
                      <input
                        type="number"
                        min={3}
                        max={50}
                        className={`${textInputClassName(false)} mt-1`}
                        value={leaderboardLimit}
                        onChange={(e) => setLeaderboardLimit(Number(e.target.value))}
                      />
                    </label>
                  </div>
                </div>
              ) : null}

              {/* Tab 3: Questions Builder with Quick Chips + Collapsible Accordions */}
              {editorTab === 'questions' ? (
                <div className="space-y-4 rounded-2xl border border-admin-border bg-surface p-5 shadow-rest sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-lg font-extrabold text-ink">
                      {label(`بنك الأسئلة (${questions.length})`, `Questions (${questions.length})`)}
                    </h2>
                    <Button size="sm" variant="secondary" onClick={() => setJsonModalOpen(true)}>
                      <IconUpload size={15} />
                      <span>{label('استيراد JSON سريع', 'Import JSON')}</span>
                    </Button>
                  </div>

                  {/* Quick Question Type Picker Chips */}
                  <div className="flex flex-wrap gap-2 rounded-xl border border-admin-border bg-admin-surface p-3">
                    <button
                      type="button"
                      onClick={() => addQuestion('SINGLE_CHOICE', false)}
                      className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 text-xs font-bold text-ink transition-colors hover:border-admin"
                    >
                      <IconPlus size={13} />
                      {label('اختيار من متعدد', 'Single Choice')}
                    </button>
                    <button
                      type="button"
                      onClick={() => addQuestion('SINGLE_CHOICE', true)}
                      className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-primary-strong/50 bg-selected px-3 text-xs font-bold text-primary-strong transition-colors hover:bg-primary/15"
                    >
                      <IconCode size={13} />
                      {label('كود + Output', 'Code + Output')}
                    </button>
                    <button
                      type="button"
                      onClick={() => addQuestion('TRUE_FALSE')}
                      className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 text-xs font-bold text-ink transition-colors hover:border-admin"
                    >
                      <IconPlus size={13} />
                      {label('صح/خطأ', 'True/False')}
                    </button>
                    <button
                      type="button"
                      onClick={() => addQuestion('MULTI_SELECT')}
                      className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 text-xs font-bold text-ink transition-colors hover:border-admin"
                    >
                      <IconPlus size={13} />
                      {label('اختيار متعدد', 'Multi-Select')}
                    </button>
                    <button
                      type="button"
                      onClick={() => addQuestion('SHORT_ANSWER')}
                      className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 text-xs font-bold text-ink transition-colors hover:border-admin"
                    >
                      <IconPlus size={13} />
                      {label('أكمل / إجابة قصيرة', 'Short Answer')}
                    </button>
                    <button
                      type="button"
                      onClick={() => addQuestion('ORDERING')}
                      className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 text-xs font-bold text-ink transition-colors hover:border-admin"
                    >
                      <IconPlus size={13} />
                      {label('ترتيب كود', 'Ordering')}
                    </button>
                    <button
                      type="button"
                      onClick={() => addQuestion('MATCHING')}
                      className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 text-xs font-bold text-ink transition-colors hover:border-admin"
                    >
                      <IconPlus size={13} />
                      {label('توصيل', 'Matching')}
                    </button>
                    <button
                      type="button"
                      onClick={() => addQuestion('ESSAY')}
                      className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 text-xs font-bold text-ink transition-colors hover:border-admin"
                    >
                      <IconPlus size={13} />
                      {label('مقالي', 'Essay')}
                    </button>
                  </div>

                  {/* Collapsible Question Accordions */}
                  <div className="space-y-3">
                    {questions.map((q, idx) => (
                      <QuestionEditorItem
                        key={q.id}
                        question={q}
                        index={idx}
                        total={questions.length}
                        expanded={expandedQIds.has(q.id)}
                        onToggle={() => toggleExpand(q.id)}
                        onMoveUp={() => moveQuestion(idx, -1)}
                        onMoveDown={() => moveQuestion(idx, 1)}
                        ar={ar}
                        label={label}
                        onChange={(next) =>
                          setQuestions((prev) => prev.map((item, i) => (i === idx ? next : item)))
                        }
                        onRemove={() => setQuestions((prev) => prev.filter((_, i) => i !== idx))}
                      />
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            /* Results & Honor Roll View */
            <div className="space-y-5">
              {attemptsData ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                  <div className="rounded-xl border border-admin-border bg-admin-surface p-4">
                    <p className="text-xs font-semibold text-muted">{label('المحاولات', 'Attempts')}</p>
                    <p className="mt-1 text-2xl font-black tabular-nums text-ink">{attemptsData.summary.totalAttempts}</p>
                  </div>
                  <div className="rounded-xl border border-admin-border bg-admin-surface p-4">
                    <p className="text-xs font-semibold text-muted">{label('مصححة', 'Graded')}</p>
                    <p className="mt-1 text-2xl font-black tabular-nums text-success-fg">{attemptsData.summary.gradedCount}</p>
                  </div>
                  <div className="rounded-xl border border-admin-border bg-admin-surface p-4">
                    <p className="text-xs font-semibold text-muted">{label('بانتظار التصحيح', 'Pending essay')}</p>
                    <p className="mt-1 text-2xl font-black tabular-nums text-pending-fg">{attemptsData.summary.pendingReviewCount}</p>
                  </div>
                  <div className="rounded-xl border border-admin-border bg-admin-surface p-4">
                    <p className="text-xs font-semibold text-muted">{label('متوسط الدرجات', 'Avg score')}</p>
                    <p className="mt-1 text-2xl font-black tabular-nums text-primary-strong">{attemptsData.summary.averageScorePercent ?? '—'}%</p>
                  </div>
                  <div className="rounded-xl border border-admin-border bg-admin-surface p-4">
                    <p className="text-xs font-semibold text-muted">{label('نسبة النجاح', 'Pass rate')}</p>
                    <p className="mt-1 text-2xl font-black tabular-nums text-ink">{attemptsData.summary.passRatePercent ?? '—'}%</p>
                  </div>
                </div>
              ) : null}

              {/* Results Sub-tabs */}
              <div className="flex flex-wrap gap-2 rounded-2xl border border-admin-border bg-admin-surface p-1.5">
                <button
                  type="button"
                  onClick={() => setResultsTab('honor')}
                  className={`inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl px-4 text-xs font-extrabold sm:text-sm ${
                    resultsTab === 'honor' ? 'bg-admin-selected text-ink shadow-rest' : 'text-muted hover:text-ink'
                  }`}
                >
                  <IconTrophy size={15} />
                  <span>{label('لوحة الشرف والتصدير', 'Honor Roll & Export')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setResultsTab('attempts')}
                  className={`inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl px-4 text-xs font-extrabold sm:text-sm ${
                    resultsTab === 'attempts' ? 'bg-admin-selected text-ink shadow-rest' : 'text-muted hover:text-ink'
                  }`}
                >
                  <IconFileText size={15} />
                  <span>{label('محاولات الطلاب والتصحيح', 'Student Attempts & Grading')}</span>
                </button>
              </div>

              {resultsTab === 'honor' && leaderboard && resultsExamId ? (
                <ExamLeaderboardCard
                  leaderboard={leaderboard}
                  showAdminActions={true}
                  toggling={busy}
                  onTogglePublic={(next) => {
                    setBusy(true);
                    void adminToggleExamLeaderboard(resultsExamId, { leaderboardPublic: next })
                      .then(() => openResults(resultsExamId))
                      .finally(() => setBusy(false));
                  }}
                />
              ) : null}

              {resultsTab === 'attempts' && resultsExamId && attemptsData ? (
                <div className="space-y-4 rounded-2xl border border-admin-border bg-surface p-5 shadow-rest">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { id: 'ALL' as const, txt: label('الكل', 'All') },
                        { id: 'PENDING_REVIEW' as const, txt: label('بانتظار التصحيح', 'Pending') },
                        { id: 'GRADED' as const, txt: label('مصححة', 'Graded') },
                        { id: 'IN_PROGRESS' as const, txt: label('قيد الحل', 'In progress') },
                      ].map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setAttemptFilter(f.id)}
                          className={`min-h-[34px] cursor-pointer rounded-full border px-3 text-xs font-bold transition-colors ${
                            attemptFilter === f.id
                              ? 'border-admin bg-admin-selected text-ink'
                              : 'border-border bg-elevated text-muted hover:text-ink'
                          }`}
                        >
                          {f.txt}
                        </button>
                      ))}
                    </div>
                    <a
                      href={`/api/admin/exams/${encodeURIComponent(resultsExamId)}/export.csv`}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-control border border-border-strong bg-elevated px-3.5 text-xs font-bold text-ink no-underline transition-colors hover:border-primary-strong"
                    >
                      <IconDownload size={14} />
                      <span>{label('تصدير CSV', 'Export CSV')}</span>
                    </a>
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-border">
                    <table className="w-full min-w-[600px] border-collapse text-sm">
                      <thead className="bg-elevated text-xs font-bold text-muted">
                        <tr>
                          <th className="px-4 py-3 text-start">{label('الطالب', 'Student')}</th>
                          <th className="px-4 py-3 text-start">{label('الحالة', 'State')}</th>
                          <th className="px-4 py-3 text-start">{label('الدرجة', 'Score')}</th>
                          <th className="px-4 py-3 text-start">{label('تبديل التبويب', 'Tabs')}</th>
                          <th className="px-4 py-3 text-start">{label('إجراء', 'Action')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {filteredAttempts.map((a) => (
                          <tr key={a.id} className="bg-surface hover:bg-elevated/40">
                            <td className="px-4 py-3 font-semibold text-ink">
                              {a.student.displayName}
                              <div dir="ltr" className="text-xs font-normal text-muted">{a.student.email}</div>
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                                  a.state === 'GRADED'
                                    ? 'border-success-fg/35 bg-success-bg text-success-fg'
                                    : a.state === 'PENDING_REVIEW'
                                      ? 'border-pending-fg/35 bg-pending-bg text-pending-fg'
                                      : 'border-border bg-elevated text-muted'
                                }`}
                              >
                                {a.state}
                              </span>
                            </td>
                            <td className="px-4 py-3 font-bold tabular-nums text-ink">
                              {a.scorePercent !== null ? `${a.scorePercent}% (${a.earnedPoints}/${a.totalPoints})` : '—'}
                            </td>
                            <td className="px-4 py-3 tabular-nums text-muted">{a.tabSwitchCount}</td>
                            <td className="px-4 py-3">
                              {a.state !== 'IN_PROGRESS' ? (
                                <Button size="sm" variant="secondary" onClick={() => void openAttemptReview(resultsExamId, a.id)}>
                                  {a.state === 'PENDING_REVIEW'
                                    ? label('تصحيح المقالي', 'Grade essay')
                                    : label('عرض الإجابات', 'View answers')}
                                </Button>
                              ) : null}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}

              {/* Essay Review Panel */}
              {reviewingAttempt ? (
                <div className="space-y-4 rounded-2xl border border-primary-strong/50 bg-surface p-5 shadow-lift">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                    <h3 className="text-lg font-extrabold text-ink">
                      {label('مراجعة وتصحيح:', 'Reviewing:')} {reviewingAttempt.student.displayName}
                    </h3>
                    <Button size="sm" variant="secondary" onClick={() => setReviewingAttempt(null)}>
                      {label('إغلاق', 'Close')}
                    </Button>
                  </div>
                  {reviewingAttempt.content.questions
                    .filter((q) => q.type === 'ESSAY')
                    .map((q) => {
                      const ans = reviewingAttempt.answers.find((a) => a.questionId === q.id);
                      const val = essayGrades[q.id] ?? { earnedPoints: '0', feedbackAr: '' };
                      return (
                        <div key={q.id} className="space-y-3 rounded-xl border border-border bg-elevated/50 p-4">
                          <p className="font-bold text-ink">
                            {ar ? q.titleAr : q.titleEn} ({q.points} {label('درجة', 'pts')})
                          </p>
                          <p className="whitespace-pre-wrap rounded-lg border border-border bg-surface p-3.5 text-sm leading-relaxed text-ink">
                            {ans?.text || label('لم يكتب الطالب نصًا', 'No text provided')}
                          </p>
                          <div className="grid gap-3 sm:grid-cols-2">
                            <label className="block">
                              <span className="text-xs font-bold text-ink">
                                {label(`الدرجة (من ${q.points})`, `Points (0–${q.points})`)}
                              </span>
                              <input
                                type="number"
                                min={0}
                                max={q.points}
                                step="0.5"
                                className={`${textInputClassName(false)} mt-1`}
                                value={val.earnedPoints}
                                onChange={(e) =>
                                  setEssayGrades((prev) => ({
                                    ...prev,
                                    [q.id]: { ...val, earnedPoints: e.target.value },
                                  }))
                                }
                              />
                            </label>
                            <label className="block">
                              <span className="text-xs font-bold text-ink">{label('ملاحظة للطالب', 'Feedback')}</span>
                              <input
                                className={`${textInputClassName(false)} mt-1`}
                                value={val.feedbackAr}
                                onChange={(e) =>
                                  setEssayGrades((prev) => ({
                                    ...prev,
                                    [q.id]: { ...val, feedbackAr: e.target.value },
                                  }))
                                }
                              />
                            </label>
                          </div>
                        </div>
                      );
                    })}
                  <Button variant="admin" disabled={busy} onClick={() => void submitEssayGrades()}>
                    {label('اعتماد الدرجات وتحديث لوحة الشرف', 'Save grades & update Honor Roll')}
                  </Button>
                </div>
              ) : null}
            </div>
          )}

          {/* JSON Import Modal */}
          {jsonModalOpen ? (
            <div
              role="dialog"
              aria-modal="true"
              className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/75 p-4 backdrop-blur-sm"
              onClick={(e) => {
                if (e.target === e.currentTarget && !busy) setJsonModalOpen(false);
              }}
            >
              <div className="w-full max-w-2xl space-y-4 rounded-2xl border border-border-strong bg-surface p-6 shadow-lift">
                <h3 className="text-lg font-extrabold text-ink">{label('استيراد الأسئلة من JSON', 'Import questions from JSON')}</h3>
                <textarea
                  dir="ltr"
                  rows={12}
                  className={`${textInputClassName(false)} font-mono text-xs`}
                  value={jsonText}
                  onChange={(e) => setJsonText(e.target.value)}
                />
                <div className="flex justify-end gap-2">
                  <Button variant="secondary" size="sm" onClick={() => setJsonModalOpen(false)}>
                    {label('إلغاء', 'Cancel')}
                  </Button>
                  <Button variant="admin" size="sm" disabled={busy} onClick={() => void handleImportJson()}>
                    {label('استيراد الآن', 'Import now')}
                  </Button>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </Container>
    </main>
  );
}

function QuestionEditorItem({
  question: q,
  index,
  total,
  expanded,
  onToggle,
  onMoveUp,
  onMoveDown,
  ar,
  label,
  onChange,
  onRemove,
}: {
  question: AdminExamQuestion;
  index: number;
  total: number;
  expanded: boolean;
  onToggle: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  ar: boolean;
  label: (a: string, e: string) => string;
  onChange: (next: AdminExamQuestion) => void;
  onRemove: () => void;
}): JSX.Element {
  return (
    <div className="overflow-hidden rounded-xl border border-admin-border bg-elevated/40">
      {/* Accordion Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-admin-surface px-4 py-3">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-admin-selected text-xs font-black tabular-nums text-admin">
            {index + 1}
          </span>
          <span className="rounded-md border border-border bg-surface px-2 py-0.5 text-[11px] font-bold text-muted">
            {questionTypeLabel(q.type, ar)}
          </span>
          <span className="truncate text-sm font-bold text-ink">
            {q.titleAr || label('سؤال بدون نص…', 'Untitled question…')}
          </span>
          <span className="shrink-0 rounded-md bg-selected px-2 py-0.5 text-[11px] font-extrabold tabular-nums text-primary-strong">
            {q.points} {label('درجة', 'pts')}
          </span>
        </button>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={index === 0}
            onClick={onMoveUp}
            aria-label={label('تحريك لأعلى', 'Move up')}
            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-border bg-surface text-ink disabled:cursor-not-allowed disabled:opacity-40"
          >
            <IconChevronUp size={16} />
          </button>
          <button
            type="button"
            disabled={index === total - 1}
            onClick={onMoveDown}
            aria-label={label('تحريك لأسفل', 'Move down')}
            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-border bg-surface text-ink disabled:cursor-not-allowed disabled:opacity-40"
          >
            <IconChevronDown size={16} />
          </button>
          <button
            type="button"
            onClick={onRemove}
            aria-label={label('حذف السؤال', 'Delete question')}
            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-error-fg/35 bg-error-bg text-error-fg hover:brightness-95"
          >
            <IconTrash size={15} />
          </button>
        </div>
      </div>

      {/* Accordion Body */}
      {expanded ? (
        <div className="space-y-3 border-t border-admin-border p-4">
          <div className="flex flex-wrap items-center gap-2">
            <select
              className="min-w-[170px] rounded-lg border border-border-strong bg-surface pe-8 ps-3 py-2 text-xs font-bold text-ink"
              value={q.type}
              onChange={(e) => {
                const nextType = e.target.value as ExamQuestionType;
                const fresh = makeBlankQuestion(nextType, index);
                onChange({
                  ...fresh,
                  id: q.id,
                  titleAr: q.titleAr,
                  titleEn: q.titleEn,
                  points: q.points,
                  codeSnippet: q.codeSnippet,
                  explanationAr: q.explanationAr,
                });
              }}
            >
              <option value="SINGLE_CHOICE">{label('اختيار من متعدد', 'Single Choice')}</option>
              <option value="TRUE_FALSE">{label('صح أو خطأ', 'True / False')}</option>
              <option value="MULTI_SELECT">{label('اختيار أكثر من إجابة', 'Multi-Select')}</option>
              <option value="SHORT_ANSWER">{label('أكمل / إجابة قصيرة', 'Short Answer')}</option>
              <option value="ORDERING">{label('ترتيب الخطوات / الكود', 'Ordering')}</option>
              <option value="MATCHING">{label('توصيل / مطابقة', 'Matching')}</option>
              <option value="ESSAY">{label('مقالي (نص / صورة)', 'Essay')}</option>
            </select>
            <label className="inline-flex items-center gap-1.5 text-xs font-bold text-muted">
              <span>{label('الدرجة:', 'Points:')}</span>
              <input
                type="number"
                min={1}
                max={100}
                className="w-20 rounded-lg border border-border-strong bg-surface px-2.5 py-2 text-xs font-bold tabular-nums text-ink"
                value={q.points}
                onChange={(e) => onChange({ ...q, points: Math.max(1, Number(e.target.value || 1)) })}
              />
            </label>
          </div>

          <input
            className={textInputClassName(false)}
            placeholder={label('نص السؤال بالعربية *', 'Question prompt (AR) *')}
            value={q.titleAr}
            onChange={(e) => onChange({ ...q, titleAr: e.target.value, titleEn: q.titleEn || e.target.value })}
          />

          {/* Optional Code Snippet */}
          <details className="rounded-lg border border-border bg-surface p-3" open={Boolean(q.codeSnippet?.code)}>
            <summary className="cursor-pointer text-xs font-bold text-primary-strong">
              {q.codeSnippet
                ? label(`كود مرفق (${q.codeSnippet.language})`, `Code snippet (${q.codeSnippet.language})`)
                : label('+ إضافة بلوك كود برمجي (اختياري)', '+ Add code snippet (optional)')}
            </summary>
            <div className="mt-2.5 space-y-2">
              <select
                dir="ltr"
                className="min-w-[140px] rounded-lg border border-border-strong bg-field pe-8 ps-3 py-1.5 text-xs font-bold text-ink"
                value={q.codeSnippet?.language ?? 'javascript'}
                onChange={(e) =>
                  onChange({
                    ...q,
                    codeSnippet: {
                      language: e.target.value as ExamCodeLanguage,
                      code: q.codeSnippet?.code ?? '',
                    },
                  })
                }
              >
                <option value="javascript">JavaScript</option>
                <option value="python">Python</option>
                <option value="html">HTML</option>
                <option value="css">CSS</option>
                <option value="sql">SQL</option>
                <option value="pseudocode">Pseudocode</option>
              </select>
              <textarea
                dir="ltr"
                rows={4}
                className={`${textInputClassName(false)} font-mono text-xs`}
                placeholder="console.log('Hello');"
                value={q.codeSnippet?.code ?? ''}
                onChange={(e) =>
                  onChange({
                    ...q,
                    codeSnippet: e.target.value
                      ? { language: q.codeSnippet?.language ?? 'javascript', code: e.target.value }
                      : undefined,
                  })
                }
              />
              {q.codeSnippet?.code ? <CodeBlockView snippet={q.codeSnippet} /> : null}
            </div>
          </details>

          {/* Type-specific Answer Key */}
          {q.type === 'SINGLE_CHOICE' || q.type === 'MULTI_SELECT' ? (
            <div className="space-y-2">
              {(q.choices ?? []).map((ch, cIdx) => {
                const isCorrect =
                  q.type === 'SINGLE_CHOICE'
                    ? q.correctChoiceId === ch.id
                    : (q.correctChoiceIds ?? []).includes(ch.id);
                return (
                  <div key={ch.id} className="flex items-center gap-2">
                    <input
                      type={q.type === 'SINGLE_CHOICE' ? 'radio' : 'checkbox'}
                      name={`correct-${q.id}`}
                      checked={isCorrect}
                      onChange={() => {
                        if (q.type === 'SINGLE_CHOICE') {
                          onChange({ ...q, correctChoiceId: ch.id });
                        } else {
                          const prev = new Set(q.correctChoiceIds ?? []);
                          if (isCorrect) prev.delete(ch.id);
                          else prev.add(ch.id);
                          onChange({ ...q, correctChoiceIds: [...prev] });
                        }
                      }}
                    />
                    <input
                      className={`${textInputClassName(false)} flex-1`}
                      value={ch.textAr}
                      onChange={(e) => {
                        const nextChoices = (q.choices ?? []).map((x, i) =>
                          i === cIdx ? { ...x, textAr: e.target.value, textEn: e.target.value } : x,
                        );
                        onChange({ ...q, choices: nextChoices });
                      }}
                    />
                  </div>
                );
              })}
              {(q.choices?.length ?? 0) < 8 ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    const nextId = `c${(q.choices?.length ?? 0) + 1}`;
                    onChange({
                      ...q,
                      choices: [...(q.choices ?? []), { id: nextId, textAr: '', textEn: '' }],
                    });
                  }}
                >
                  {label('+ إضافة اختيار', '+ Add choice')}
                </Button>
              ) : null}
            </div>
          ) : q.type === 'TRUE_FALSE' ? (
            <div className="flex gap-3 text-sm font-bold">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-surface px-4 py-2">
                <input type="radio" name={`tf-${q.id}`} checked={q.correctBool === true} onChange={() => onChange({ ...q, correctBool: true })} />
                {label('صح', 'True')}
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-surface px-4 py-2">
                <input type="radio" name={`tf-${q.id}`} checked={q.correctBool === false} onChange={() => onChange({ ...q, correctBool: false })} />
                {label('خطأ', 'False')}
              </label>
            </div>
          ) : q.type === 'SHORT_ANSWER' ? (
            <input
              className={textInputClassName(false)}
              placeholder={label('الإجابات المقبولة مفصولة بفاصلة (,)', 'Accepted answers separated by comma (,)')}
              value={(q.acceptedAnswers ?? []).join(', ')}
              onChange={(e) =>
                onChange({
                  ...q,
                  acceptedAnswers: e.target.value.split(',').map((s) => s.trim()).filter(Boolean),
                })
              }
            />
          ) : q.type === 'ORDERING' ? (
            <div className="space-y-2">
              <p className="text-xs text-muted">
                {label('أدخل العناصر بالترتيب الصحيح (سيتم خلطها للطالب):', 'Enter items in the CORRECT order (auto-shuffled for students):')}
              </p>
              {(q.items ?? []).map((it, i) => (
                <div key={it.id} className="flex flex-wrap items-center gap-2">
                  <input
                    className={`${textInputClassName(false)} flex-1`}
                    value={it.textAr}
                    onChange={(e) => {
                      const next = (q.items ?? []).map((x, idx) =>
                        idx === i ? { ...x, textAr: e.target.value, textEn: e.target.value } : x,
                      );
                      onChange({ ...q, items: next, correctOrder: next.map((x) => x.id) });
                    }}
                  />
                  <label className="inline-flex items-center gap-1 text-xs font-bold text-muted">
                    <input
                      type="checkbox"
                      checked={it.isCode === true}
                      onChange={(e) => {
                        const next = (q.items ?? []).map((x, idx) =>
                          idx === i ? { ...x, isCode: e.target.checked } : x,
                        );
                        onChange({ ...q, items: next });
                      }}
                    />
                    {label('كود', 'Code')}
                  </label>
                </div>
              ))}
              {(q.items?.length ?? 0) < 12 ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    const nextId = `i${(q.items?.length ?? 0) + 1}`;
                    const next = [...(q.items ?? []), { id: nextId, textAr: '', textEn: '' }];
                    onChange({ ...q, items: next, correctOrder: next.map((x) => x.id) });
                  }}
                >
                  {label('+ إضافة عنصر', '+ Add item')}
                </Button>
              ) : null}
            </div>
          ) : q.type === 'MATCHING' ? (
            <div className="space-y-2">
              {(q.pairs ?? []).map((p, i) => (
                <div key={p.id} className="grid gap-2 sm:grid-cols-2">
                  <input
                    className={textInputClassName(false)}
                    placeholder={ar ? 'العمود الأول' : 'Left item'}
                    value={p.leftAr}
                    onChange={(e) => {
                      const next = (q.pairs ?? []).map((x, idx) =>
                        idx === i ? { ...x, leftAr: e.target.value, leftEn: e.target.value } : x,
                      );
                      onChange({ ...q, pairs: next });
                    }}
                  />
                  <input
                    className={textInputClassName(false)}
                    placeholder={ar ? 'الإجابة المطابقة' : 'Matching right item'}
                    value={p.rightAr}
                    onChange={(e) => {
                      const next = (q.pairs ?? []).map((x, idx) =>
                        idx === i ? { ...x, rightAr: e.target.value, rightEn: e.target.value } : x,
                      );
                      onChange({ ...q, pairs: next });
                    }}
                  />
                </div>
              ))}
              {(q.pairs?.length ?? 0) < 10 ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    const nextId = `p${(q.pairs?.length ?? 0) + 1}`;
                    onChange({
                      ...q,
                      pairs: [
                        ...(q.pairs ?? []),
                        { id: nextId, leftAr: '', leftEn: '', rightAr: '', rightEn: '' },
                      ],
                    });
                  }}
                >
                  {label('+ إضافة زوج', '+ Add pair')}
                </Button>
              ) : null}
            </div>
          ) : (
            <textarea
              rows={2}
              className={textInputClassName(false)}
              placeholder={label('الإجابة النموذجية (مرجع للإدارة فقط)', 'Model answer (admin reference only)')}
              value={q.modelAnswer ?? ''}
              onChange={(e) => onChange({ ...q, modelAnswer: e.target.value })}
            />
          )}

          <input
            className={textInputClassName(false)}
            placeholder={label('شرح الإجابة (اختياري — يظهر للطالب بعد إعلان النتيجة)', 'Explanation (optional — shown after results release)')}
            value={q.explanationAr ?? ''}
            onChange={(e) =>
              onChange({
                ...q,
                explanationAr: e.target.value || undefined,
                explanationEn: e.target.value || undefined,
              })
            }
          />
        </div>
      ) : null}
    </div>
  );
}
