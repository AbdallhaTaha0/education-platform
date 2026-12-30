import { describe, expect, it } from 'vitest';
import {
  answers,
  content,
  matchingRightToken,
  publicContent,
} from '../../src/modules/assessments/contracts.js';
import {
  availableWithoutIde,
  choiceOnly,
  gradeChoices,
} from '../../src/modules/assessments/availability.js';
import { parseAssessmentJsonImport } from '../../src/modules/assessments/json-import.js';

describe('assessments all 7 question types', () => {
  const sampleRaw = {
    titleAr: 'واجب شامل للأنواع السبعة',
    titleEn: 'All 7 Types Quiz',
    instructionsAr: 'أجب عن جميع الأسئلة.',
    instructionsEn: 'Answer all questions.',
    showExplanations: true,
    questions: [
      {
        id: 'q1',
        type: 'CHOICE',
        titleAr: 'ما ناتج الكود؟',
        titleEn: 'What is the output?',
        codeSnippet: { language: 'javascript', code: 'let x = 5;\nconsole.log(x * 2);' },
        choices: [
          { id: 'a', textAr: '5', textEn: '5' },
          { id: 'b', textAr: '10', textEn: '10' },
        ],
        correctChoiceId: 'b',
        explanationAr: '5 × 2 = 10',
      },
      {
        id: 'q2',
        type: 'TRUE_FALSE',
        titleAr: 'الشرط === يقارن النوع والقيمة.',
        titleEn: '=== compares value and type.',
        correctBool: true,
      },
      {
        id: 'q3',
        type: 'MULTI_SELECT',
        titleAr: 'اختر اللغات البرمجية:',
        titleEn: 'Select programming languages:',
        choices: [
          { id: 'a', textAr: 'Python', textEn: 'Python' },
          { id: 'b', textAr: 'JavaScript', textEn: 'JavaScript' },
          { id: 'c', textAr: 'CSS', textEn: 'CSS' },
        ],
        correctChoiceIds: ['a', 'b'],
      },
      {
        id: 'q4',
        type: 'SHORT_ANSWER',
        titleAr: 'ما ناتج 15 + 25؟',
        titleEn: 'What is 15 + 25?',
        acceptedAnswers: ['40'],
        normalizeArabicDigits: true,
      },
      {
        id: 'q5',
        type: 'ORDERING',
        titleAr: 'رتب خطوات الكود:',
        titleEn: 'Order the steps:',
        items: [
          { id: 'i1', textAr: 'let x = 1;', textEn: 'let x = 1;', isCode: true },
          { id: 'i2', textAr: 'x += 2;', textEn: 'x += 2;', isCode: true },
          { id: 'i3', textAr: 'console.log(x);', textEn: 'console.log(x);', isCode: true },
        ],
        correctOrder: ['i1', 'i2', 'i3'],
      },
      {
        id: 'q6',
        type: 'MATCHING',
        titleAr: 'وصّل المصطلح بالتعريف:',
        titleEn: 'Match terms:',
        pairs: [
          { id: 'p1', leftAr: 'HTML', leftEn: 'HTML', rightAr: 'الهيكل', rightEn: 'Structure' },
          { id: 'p2', leftAr: 'CSS', leftEn: 'CSS', rightAr: 'التنسيق', rightEn: 'Styling' },
        ],
      },
    ],
  };

  it('validates, strips private keys, hashes matching tokens, and grades all 6 objective types including Arabic digits', () => {
    const parsed = content(sampleRaw);
    expect(choiceOnly(parsed)).toBe(true);
    expect(availableWithoutIde(parsed)).toBe(true);

    const seed = 'student-1:assess-1:1';
    const pub = publicContent(parsed, seed);

    // No secret keys leaked
    for (const q of pub.questions) {
      expect(q).not.toHaveProperty('correctChoiceId');
      expect(q).not.toHaveProperty('correctChoiceIds');
      expect(q).not.toHaveProperty('correctBool');
      expect(q).not.toHaveProperty('acceptedAnswers');
      expect(q).not.toHaveProperty('correctOrder');
      expect(q).not.toHaveProperty('pairs');
      expect(q).not.toHaveProperty('explanationAr');
    }

    const q6 = pub.questions.find((q) => q.id === 'q6')!;
    expect(q6.leftItems).toHaveLength(2);
    expect(q6.rightItems).toHaveLength(2);
    // Right tokens are hashed, NOT raw pair IDs
    expect(q6.rightItems!.map((r) => r.id)).not.toContain('p1');
    expect(q6.rightItems!.map((r) => r.id)).not.toContain('p2');

    const tok1 = matchingRightToken(`${seed}:q6`, 'p1');
    const tok2 = matchingRightToken(`${seed}:q6`, 'p2');

    const submitted = answers(
      [
        { questionId: 'q1', choiceId: 'b' },
        { questionId: 'q2', boolValue: true },
        { questionId: 'q3', choiceIds: ['b', 'a'] }, // order independent
        { questionId: 'q4', text: '٤٠' }, // Arabic-Indic digits
        { questionId: 'q5', orderedIds: ['i1', 'i2', 'i3'] },
        { questionId: 'q6', matches: { p1: tok1, p2: tok2 } },
      ],
      parsed,
      false,
      undefined,
      seed,
    );

    const result = gradeChoices(parsed, submitted, seed);
    expect(result.correct).toBe(true);
    expect(result.scorePercent).toBe(100);
    expect(result.questions).toHaveLength(6);
    expect(result.questions[0]?.explanationAr).toBe('5 × 2 = 10');
  });

  it('imports all new question types from JSON while preserving legacy lowercase true_false', () => {
    const imported = parseAssessmentJsonImport({
      titleAr: 'اختبار استيراد',
      questions: [
        { type: 'true_false', promptAr: 'قديم', correctAnswer: true },
        { type: 'TRUE_FALSE', promptAr: 'جديد', correctBool: false },
        { type: 'multi_select', promptAr: 'متعدد', options: ['أ', 'ب', 'ج'], correctAnswers: [0, 2] },
        { type: 'short_answer', promptAr: 'قصير', acceptedAnswers: ['40'] },
        { type: 'ordering', promptAr: 'ترتيب', items: ['خطوة 1', 'خطوة 2'] },
        {
          type: 'matching',
          promptAr: 'توصيل',
          pairs: [
            { leftAr: 'A', rightAr: '1' },
            { leftAr: 'B', rightAr: '2' },
          ],
        },
        { type: 'essay', promptAr: 'مقالي', answer: 'شرح' },
      ],
    });
    expect(imported.content.questions.map((q) => q.type)).toEqual([
      'CHOICE',
      'TRUE_FALSE',
      'MULTI_SELECT',
      'SHORT_ANSWER',
      'ORDERING',
      'MATCHING',
      'ESSAY',
    ]);
    expect(availableWithoutIde(imported.content)).toBe(true);
  });
});
