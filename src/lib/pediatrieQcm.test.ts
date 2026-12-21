import { describe, expect, it } from 'vitest';
import type { PediatrieQcmQuestion } from '../data/pediatrieQcm';
import {
  isPediatrieQcmAnswerCorrect,
  normalizeQcmSearch,
  readPediatrieQcmProgress,
  summarizePediatrieQcmProgress,
} from './pediatrieQcm';

const question: PediatrieQcmQuestion = {
  id: 'q1',
  subject: '',
  question: 'Question',
  context: '',
  options: { A: 'A', B: 'B', C: 'C' },
  correctAnswers: ['A', 'C'],
  answerStatus: 'source',
  answerVerified: true,
  explanation: '',
  sources: [],
  resources: [],
};

describe('pediatric QCM helpers', () => {
  it('normalizes accented search text', () => {
    expect(normalizeQcmSearch('  Néonatalogie  ')).toBe('neonatalogie');
    expect(normalizeQcmSearch('Troubles d’adaptation')).toBe('troubles dadaptation');
  });

  it('requires all and only the recorded correct options', () => {
    expect(isPediatrieQcmAnswerCorrect(question, ['C', 'A'])).toBe(true);
    expect(isPediatrieQcmAnswerCorrect(question, ['A'])).toBe(false);
    expect(isPediatrieQcmAnswerCorrect(question, ['A', 'B', 'C'])).toBe(false);
  });

  it('does not grade questions with missing or invalid answer keys', () => {
    expect(isPediatrieQcmAnswerCorrect({ ...question, correctAnswers: [] }, ['A'])).toBe(false);
    expect(isPediatrieQcmAnswerCorrect({ ...question, correctAnswers: ['Z'] }, ['Z'])).toBe(false);
  });

  it('loads persisted progress and reports scoped totals', () => {
    const progress = readPediatrieQcmProgress(JSON.stringify({
      q1: { selected: ['A', 'C'], correct: true },
      q2: { selected: ['B'], correct: false },
    }));
    expect(summarizePediatrieQcmProgress([question], progress)).toEqual({
      total: 1,
      answered: 1,
      correct: 1,
      incorrect: 0,
    });
  });

  it('rejects malformed saved progress', () => {
    expect(() => readPediatrieQcmProgress('[]')).toThrow('format de progression');
    expect(() => readPediatrieQcmProgress('{"q1":{"selected":[]}}')).toThrow('format de progression');
  });
});
