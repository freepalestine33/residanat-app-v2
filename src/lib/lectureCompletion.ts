import type { QuizResult } from '../db/db';
import type { LectureMeta } from '../types/lecture';

type LectureCompletionCounts = Pick<LectureMeta, 'id' | 'cards' | 'quiz' | 'vf'>;

export function isCustomModuleComplete(lectureProgress: readonly number[]): boolean {
  return lectureProgress.length > 0 && lectureProgress.every((percent) => percent === 100);
}

export function lectureCompletionPercent(
  lecture: LectureCompletionCounts,
  reachedCards: number,
  results: QuizResult[],
): number {
  const total = lecture.cards + lecture.quiz + lecture.vf;
  if (total === 0) return 0;
  const completedCards = Math.min(lecture.cards, Math.max(0, reachedCards));
  const latest = new Map<string, QuizResult>();
  for (const result of results) {
    if (result.lectureId !== lecture.id) continue;
    const kind = result.details.kind;
    if (kind !== 'quiz' && kind !== 'vf') continue;
    const key = `${kind}:${result.questionId}`;
    const previous = latest.get(key);
    if (!previous || result.updatedAt >= previous.updatedAt) latest.set(key, result);
  }
  const correctQuestions = [...latest.values()].filter((result) => result.details.correct === true).length;
  const completed = Math.min(total, completedCards + correctQuestions);
  return completed >= total ? 100 : Math.min(99, Math.round((completed / total) * 100));
}
