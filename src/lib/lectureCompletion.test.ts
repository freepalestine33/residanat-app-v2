import { describe, expect, it } from 'vitest';
import type { QuizResult } from '../db/db';
import { isCustomModuleComplete, lectureCompletionPercent } from './lectureCompletion';

const lecture = { id: 'amputations', cards: 10, quiz: 4, vf: 6 };

function result(
  questionId: string,
  kind: 'quiz' | 'vf',
  correct = false,
  lectureId = lecture.id,
): QuizResult {
  return {
    id: `${lectureId}-${kind}-${questionId}`,
    lectureId,
    questionId,
    score: Number(correct),
    details: { kind, correct, answer: [] },
    updatedAt: 1,
  };
}

describe('lectureCompletionPercent', () => {
  it('reaches 100% after every card is reviewed', () => {
    expect(lectureCompletionPercent(lecture, lecture.cards, [])).toBe(100);
  });

  it('uses only reviewed cards for lecture completion', () => {
    const results = [
      result('q-1', 'quiz', true),
      result('vf-1', 'vf', true),
      result('vf-2', 'vf', false),
    ];
    expect(lectureCompletionPercent(lecture, 5, results)).toBe(50);
  });

  describe('isCustomModuleComplete', () => {
    it('requires at least one lecture and every lecture at 100%', () => {
      expect(isCustomModuleComplete([])).toBe(false);
      expect(isCustomModuleComplete([100, 100])).toBe(true);
      expect(isCustomModuleComplete([100, 99])).toBe(false);
    });
  });

  it('does not count incorrect quiz answers toward card completion', () => {
    expect(lectureCompletionPercent(lecture, 0, [result('q-1', 'quiz')])).toBe(0);
  });

  it('does not use quiz or true/false results for card completion', () => {
    const results = [
      result('q-1', 'quiz', true),
      { ...result('q-1', 'quiz', false), id: 'retry-q-1', updatedAt: 2 },
      result('q-1', 'quiz', true),
    ];
    expect(lectureCompletionPercent(lecture, 0, results)).toBe(0);
  });

  it('ignores legacy quiz and true/false scores', () => {
    const results = [
      { ...result('shared', 'quiz'), score: 1, details: { kind: 'quiz', answer: [] } },
      { ...result('shared', 'quiz', true), id: 'another-correct-attempt' },
      result('shared', 'vf', true),
    ];
    expect(lectureCompletionPercent(lecture, 0, results)).toBe(0);
  });

  it('does not reach 100% until every card is reviewed', () => {
    const results = [
      ...Array.from({ length: lecture.quiz }, (_, index) => result(`q-${index}`, 'quiz', true)),
      ...Array.from({ length: lecture.vf - 1 }, (_, index) => result(`vf-${index}`, 'vf', true)),
    ];
    expect(lectureCompletionPercent(lecture, lecture.cards - 1, results)).toBe(90);
  });

  it('never rounds an incomplete lecture up to 100%', () => {
    expect(lectureCompletionPercent({ id: lecture.id, cards: 200, quiz: 0, vf: 0 }, 199, [])).toBe(99);
  });

  it('handles lectures with zero true/false questions', () => {
    const noVfLecture = { ...lecture, cards: 2, quiz: 1, vf: 0 };
    expect(lectureCompletionPercent(noVfLecture, 2, [result('q-1', 'quiz', true)])).toBe(100);
  });

  it('ignores quiz results from other lectures', () => {
    const results = [result('q-1', 'quiz', true, 'another-course')];
    expect(lectureCompletionPercent(lecture, lecture.cards, results)).toBe(100);
  });

  it('returns zero for a course with no activities', () => {
    expect(lectureCompletionPercent({ id: lecture.id, cards: 0, quiz: 0, vf: 0 }, 0, [])).toBe(0);
  });
});
