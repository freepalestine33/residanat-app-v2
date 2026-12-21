import type { PediatrieQcmQuestion } from '../data/pediatrieQcm';

export interface PediatrieQcmAnswer {
  selected: string[];
  correct: boolean;
}

export type PediatrieQcmProgress = Record<string, PediatrieQcmAnswer>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

export function normalizeQcmSearch(value: string): string {
  return value.trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’']/g, '')
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('fr');
}

export function isPediatrieQcmAnswerCorrect(question: PediatrieQcmQuestion, selected: readonly string[]): boolean {
  const correct = question.correctAnswers;
  if (!correct.length || correct.some((answer) => !(answer in question.options))) return false;
  const selectedSet = new Set(selected);
  return selectedSet.size === correct.length && correct.every((answer) => selectedSet.has(answer));
}

export function readPediatrieQcmProgress(raw: string | null): PediatrieQcmProgress {
  if (!raw) return {};
  const value: unknown = JSON.parse(raw);
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Le format de progression enregistré est invalide.');
  }
  const progress: PediatrieQcmProgress = {};
  for (const [id, answer] of Object.entries(value)) {
    if (
      !isRecord(answer) ||
      !isStringArray(answer.selected) ||
      typeof answer.correct !== 'boolean'
    ) {
      throw new Error('Le format de progression enregistré est invalide.');
    }
    progress[id] = { selected: answer.selected, correct: answer.correct };
  }
  return progress;
}

export function summarizePediatrieQcmProgress(
  questions: readonly PediatrieQcmQuestion[],
  progress: PediatrieQcmProgress,
) {
  const gradable = questions.filter((question) =>
    question.correctAnswers.length > 0 &&
    question.correctAnswers.every((answer) => answer in question.options),
  );
  const answered = gradable.filter((question) => progress[question.id] !== undefined);
  const correct = answered.filter((question) => progress[question.id].correct).length;
  return {
    total: gradable.length,
    answered: answered.length,
    correct,
    incorrect: answered.length - correct,
  };
}
