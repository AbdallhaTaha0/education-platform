import { describe, expect, it } from 'vitest';
import { publicContent } from '../../src/modules/assessments/contracts.js';
import { parseAssessmentJsonImport } from '../../src/modules/assessments/json-import.js';
import { ApiError } from '../../src/modules/identity/errors.js';

describe('assessment JSON import', () => {
  it('imports practice/question-bank JSON (mcq, true_false, essay) and strips modelAnswer from publicContent', () => {
    const imported = parseAssessmentJsonImport({
      lessonCode: '5-1',
      titleAr: 'طرق جمع البيانات',
      questions: [
        {
          id: '5-1-tb-mcq-1',
          source: 'textbook',
          type: 'mcq',
          difficulty: 'easy',
          promptAr: 'اختر المثال الأنسب على البيانات الثانوية:',
          options: ['خيار 1', 'إحصاءات سكانية نشرتها الحكومة', 'خيار 3', 'خيار 4'],
          correctAnswer: 1,
          explanationAr: 'بيانات ثانوية.',
        },
        {
          id: '5-1-sim-tf-1',
          source: 'similar',
          type: 'true_false',
          difficulty: 'easy',
          promptAr: 'النتيجة صحيحة دائمًا حتى لو كانت البيانات غير مناسبة.',
          correctAnswer: false,
          explanationAr: 'خطأ.',
        },
        {
          id: '5-1-tb-essay-1',
          source: 'textbook',
          type: 'essay',
          difficulty: 'hard',
          promptAr: 'اشرح لماذا العينة المتحيّزة تجعل التحليل عديم القيمة؟',
          correctAnswer: 'لأن العينة نموذج مصغر غير ممثل للواقع.',
          explanationAr: 'درجتان لدور العينة.',
        },
      ],
    });

    expect(imported.kind).toBe('ASSIGNMENT');
    expect(imported.required).toBe(false);
    expect(imported.content.titleAr).toBe('طرق جمع البيانات');
    expect(imported.content.titleEn).toBe('طرق جمع البيانات');
    expect(imported.content.questions).toHaveLength(3);

    const [mcq, tf, essay] = imported.content.questions;
    expect(mcq).toMatchObject({ id: '5-1-tb-mcq-1', type: 'CHOICE', correctChoiceId: 'b' });
    expect(tf).toMatchObject({ id: '5-1-sim-tf-1', type: 'CHOICE', correctChoiceId: 'false' });
    expect(tf?.choices).toEqual([
      { id: 'true', textAr: 'صح', textEn: 'True' },
      { id: 'false', textAr: 'خطأ', textEn: 'False' },
    ]);
    expect(essay?.type).toBe('ESSAY');
    expect(essay?.modelAnswer).toContain('لأن العينة نموذج مصغر غير ممثل للواقع.');
    expect(essay?.modelAnswer).toContain('درجتان لدور العينة.');

    const pub = publicContent(imported.content);
    expect(JSON.stringify(pub)).not.toContain('modelAnswer');
    expect(JSON.stringify(pub)).not.toContain('لأن العينة نموذج مصغر');
    expect(JSON.stringify(pub)).not.toContain('correctChoiceId');
  });

  it('imports sectioned homework JSON with short-answer items as ESSAY and MCQ items as CHOICE', () => {
    const imported = parseAssessmentJsonImport({
      lessonCode: '5-1',
      titleAr: 'واجب الدرس 5-1: طرق جمع البيانات',
      totalMarks: 25,
      sections: [
        {
          titleAr: 'أكمل الفراغات',
          marks: 4,
          items: [
            { id: 'hw-1', promptAr: 'المرحلة الأولى تُسمى ...', answer: 'جمع البيانات' },
            { id: 'hw-2', promptAr: 'استبيان جديد يُعد بيانات ...', answer: 'أولية' },
          ],
        },
        {
          titleAr: 'اختيار من متعدد',
          marks: 5,
          items: [
            {
              id: 'hw-mcq-1',
              promptAr: 'أي مما يلي بيانات غير مناسبة؟',
              options: ['المواصلات', 'لون الحقيبة', 'المسافة', 'الاستيقاظ'],
              correctAnswer: 1,
            },
          ],
        },
      ],
    });

    expect(imported.kind).toBe('ASSIGNMENT');
    expect(imported.content.questions).toHaveLength(3);
    expect(imported.content.questions[0]).toMatchObject({
      id: 'hw-1',
      type: 'ESSAY',
      titleAr: '[أكمل الفراغات] المرحلة الأولى تُسمى ...',
      modelAnswer: 'جمع البيانات',
    });
    expect(imported.content.questions[2]).toMatchObject({
      id: 'hw-mcq-1',
      type: 'CHOICE',
      correctChoiceId: 'b',
    });
  });

  it('imports timed quiz JSON with more than 10 questions (e.g. 14) as QUIZ', () => {
    const questions = Array.from({ length: 14 }, (_, i) =>
      i < 10
        ? {
            id: `q-${i + 1}`,
            type: 'mcq',
            marks: 1,
            promptAr: `سؤال اختيار ${i + 1}`,
            options: ['أ', 'ب', 'ج', 'د'],
            correctAnswer: 1,
          }
        : {
            id: `q-${i + 1}`,
            type: 'true_false',
            marks: 1.5,
            promptAr: `سؤال صح أو خطأ ${i + 1}`,
            correctAnswer: i % 2 === 0,
          },
    );

    const imported = parseAssessmentJsonImport({
      lessonCode: '5-1',
      titleAr: 'اختبار قصير — الدرس 5-1: طرق جمع البيانات',
      durationMinutes: 15,
      totalMarks: 20,
      questions,
    });

    expect(imported.kind).toBe('QUIZ');
    expect(imported.content.questions).toHaveLength(14);
    expect(imported.content.instructionsAr).toContain('15 دقيقة');
  });

  it('rejects malformed payloads, invalid option indices, and >50 questions', () => {
    expect(() => parseAssessmentJsonImport({ titleAr: 'فارغ' })).toThrow(ApiError);
    expect(() =>
      parseAssessmentJsonImport({
        titleAr: 'خطأ',
        questions: [{ type: 'mcq', promptAr: 'سؤال', options: ['أ', 'ب'], correctAnswer: 5 }],
      }),
    ).toThrow(ApiError);
    expect(() =>
      parseAssessmentJsonImport({
        titleAr: 'كثير جدًا',
        questions: Array.from({ length: 51 }, (_, i) => ({
          id: `q-${i}`,
          type: 'true_false',
          promptAr: `سؤال ${i}`,
          correctAnswer: true,
        })),
      }),
    ).toThrow(ApiError);
  });
});
