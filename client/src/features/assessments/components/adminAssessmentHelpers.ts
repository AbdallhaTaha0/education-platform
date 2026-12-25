import { assessmentApi, errorLabel } from '../api';
import { revisionSnapshot, type Entry, type Question } from './types';

export function emptyChoiceQuestion(): Question {
  return {
    id: crypto.randomUUID(),
    type: 'CHOICE',
    titleAr: '',
    titleEn: '',
    choices: [
      { id: 'a', textAr: '', textEn: '' },
      { id: 'b', textAr: '', textEn: '' },
    ],
    correctChoiceId: '',
  };
}

export async function importAssessmentJson({
  lessonId,
  file,
  ar,
  label,
}: {
  lessonId: string;
  file: File;
  ar: boolean;
  label: (a: string, e: string) => string;
}): Promise<{ created: Entry; message: string } | { error: string }> {
  if (file.size > 256 * 1024) {
    return {
      error: label(
        'حجم ملف JSON كبير جدًا (الحد الأقصى 256 كيلوبايت).',
        'JSON file is too large (maximum 256 KB).',
      ),
    };
  }
  try {
    const parsed: unknown = JSON.parse(await file.text());
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        error: label(
          'يجب أن يحتوي الملف على كائن JSON واحد للأسئلة.',
          'The file must contain a single JSON object.',
        ),
      };
    }
    const created = await assessmentApi<Entry>(
      `/admin/assessments/lessons/${lessonId}/import-json`,
      'POST',
      parsed as Record<string, unknown>,
    );
    const title = ar ? created.content.titleAr : created.content.titleEn;
    return {
      created,
      message: label(
        `تم استيراد «${title}» (${created.content.questions.length} سؤال) كمسودة. راجعه ثم اضغط «نشر».`,
        `Imported "${title}" (${created.content.questions.length} questions) as a draft. Review and click Publish.`,
      ),
    };
  } catch (e) {
    const serverMsg =
      e && typeof e === 'object' && 'message' in e && typeof e.message === 'string' && e.message
        ? e.message
        : '';
    return {
      error:
        e instanceof SyntaxError
          ? label(
              'ملف JSON غير صالح. تأكد من تنسيق الملف وحاول مرة تانية.',
              'Invalid JSON file. Check the file syntax and try again.',
            )
          : `${label('استيراد JSON', 'JSON import')}: ${errorLabel(e, ar)}${serverMsg ? ` (${serverMsg})` : ''}`,
    };
  }
}

export async function transitionAssessment({
  id,
  action,
  label,
}: {
  id: string;
  action: string;
  label: (a: string, e: string) => string;
}): Promise<{ result: Entry; message: string; snapshot?: string }> {
  const result = await assessmentApi<Entry>(`/admin/assessments/${id}/${action}`, 'POST', {});
  const message =
    action === 'publish'
      ? label(
          `تم نشر النسخة ${result.version} بنجاح.`,
          `Revision ${result.version} published successfully.`,
        )
      : label('تمت أرشفة التقييم.', 'Assessment archived.');
  return {
    result,
    message,
    snapshot: action === 'publish' ? revisionSnapshot(result) : undefined,
  };
}
