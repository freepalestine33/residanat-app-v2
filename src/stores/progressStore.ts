import { create } from 'zustand';

/** Number of entries currently stored in the local error journal (see errorStore). */
function readErrorJournalCount(): number {
  try {
    const raw = localStorage.getItem('sa_errors_v3');
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
}

/** Consecutive days with at least one reviewed card, ending today or yesterday. */
function reviewStreak(rows: Array<{ updated?: number }>, now = Date.now()): number {
  const days = new Set<string>();
  for (const row of rows) {
    const updated = Number(row.updated);
    if (Number.isFinite(updated) && updated > 0) days.add(new Date(updated).toDateString());
  }
  if (!days.size) return 0;
  const cursor = new Date(now);
  cursor.setHours(0, 0, 0, 0);
  if (!days.has(cursor.toDateString())) {
    cursor.setDate(cursor.getDate() - 1);
    if (!days.has(cursor.toDateString())) return 0;
  }
  let streak = 0;
  while (days.has(cursor.toDateString())) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

/** Derive card counters from active lecture cards only. */
export function calculateCardStats(
  rows: Array<{ gid: string; due?: number; updated?: number; state?: unknown }>,
  validGids: ReadonlyMap<string, string>,
  now = Date.now(),
) {
  const activeRows = rows.filter((row) => validGids.has(row.gid));
  const reviewedRows = activeRows.filter((row) => {
    const state = row.state && typeof row.state === 'object' ? row.state as { reps?: unknown } : {};
    return Number(state.reps ?? 0) > 0;
  });
  const matureCount = activeRows.filter((row) => {
    const state = row.state && typeof row.state === 'object' ? row.state as { stability?: unknown } : {};
    const reps = row.state && typeof row.state === 'object' ? Number((row.state as { reps?: unknown }).reps ?? 0) : 0;
    return reps > 0 && Number(state.stability ?? 0) >= 21;
  }).length;
  return {
    dueCount: activeRows.filter((row) => Number(row.due) <= now).length,
    matureCount,
    streak: reviewStreak(reviewedRows, now),
    reviewedRows,
  };
}

interface ProgressState {
  dueCount: number;
  matureCount: number;
  errorCount: number;
  streak: number;
  progressPercent: number;
  loading: boolean;
  loadStats: () => Promise<void>;
  updateProgress: () => void;
}

export const useProgressStore = create<ProgressState>((set) => ({
  dueCount: 0,
  matureCount: 0,
  errorCount: 0,
  streak: 0,
  progressPercent: 0,
  loading: false,

  loadStats: async () => {
    set({ loading: true });
    try {
      const [{ db }, { loadAllLectures }] = await Promise.all([
        import('../db/db'),
        import('../data/lectures'),
      ]);
      const [rows, lectures] = await Promise.all([
        db.cards.toArray(),
        loadAllLectures(),
      ]);
      const [quizResults, { readLecturePositions }, { lectureCompletionPercent }] = await Promise.all([
        db.quizResults.toArray(),
        import('../lib/lectureProgress'),
        import('../lib/lectureCompletion'),
      ]);
      const validGids = new Map<string, string>();
      for (const lecture of lectures) for (const card of lecture.cards) validGids.set(`${lecture.id}.${card.id}`, lecture.id);
      const { dueCount: due, matureCount: mature, streak, reviewedRows } = calculateCardStats(rows, validGids);
      const errors = readErrorJournalCount();
      const positions = readLecturePositions();
      const lectureProgress = lectures.map((lecture) => lectureCompletionPercent(
        { id: lecture.id, cards: lecture.cards.length, quiz: lecture.quiz.length, vf: lecture.vf.length },
        Math.max(
          reviewedRows.filter((row) => validGids.get(row.gid) === lecture.id).length,
          (positions[lecture.id] ?? -1) + 1,
        ),
        quizResults,
      ));
      const progress = lectureProgress.length ? Math.round(lectureProgress.reduce((sum, value) => sum + value, 0) / lectureProgress.length) : 0;

      // Keep the legacy keys in step so the settings sync payload carries fresh values.
      localStorage.setItem('sa_error_count', String(errors));
      localStorage.setItem('sa_streak', String(streak));

      set({
        dueCount: due,
        matureCount: mature,
        errorCount: errors,
        streak,
        progressPercent: progress,
        loading: false,
      });
    } catch (err) {
      console.error('Failed to load stats:', err);
      set({ loading: false });
    }
  },

  updateProgress: async () => {
    await useProgressStore.getState().loadStats();
  },
}));
