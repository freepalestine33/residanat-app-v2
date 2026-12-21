import type { QuizResult } from '../db/db';
import type { LectureMeta } from '../types/lecture';

type LectureCompletionCounts = Pick<LectureMeta, 'id' | 'cards' | 'quiz' | 'vf'>;

export function isCustomModuleComplete(lectureProgress: readonly number[]): boolean {
  return lectureProgress.length > 0 && lectureProgress.every((percent) => percent === 100);
}

export function lectureCompletionPercent(
  lecture: LectureCompletionCounts,
  reviewedCards: number,
  _results: QuizResult[],
): number {
  if (lecture.cards === 0) return 0;
  const completedCards = Math.min(lecture.cards, Math.max(0, reviewedCards));
  const roundedPercent = Math.round((completedCards / lecture.cards) * 100);
  return completedCards < lecture.cards ? Math.min(roundedPercent, 99) : 100;
}
