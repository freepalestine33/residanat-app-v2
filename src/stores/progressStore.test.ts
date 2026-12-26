import { describe, expect, it } from 'vitest';
import { calculateCardStats } from './progressStore';

const DAY = 24 * 60 * 60 * 1000;
const todayAtNoon = new Date();
todayAtNoon.setHours(12, 0, 0, 0);
const NOW = todayAtNoon.getTime();

describe('calculateCardStats', () => {
  it('counts only current lecture cards and derives due, maturity, and streak correctly', () => {
    const yesterday = NOW - DAY;
    const validGids = new Map([
      ['lecture.a', 'lecture'],
      ['lecture.b', 'lecture'],
      ['lecture.c', 'lecture'],
    ]);
    const rows = [
      { gid: 'lecture.a', due: NOW - 1, updated: NOW, state: { reps: 2, stability: 24 } },
      { gid: 'lecture.b', due: NOW + DAY, updated: yesterday, state: { reps: 1, stability: 8 } },
      { gid: 'lecture.c', due: NOW - 1, updated: NOW, state: { reps: 0, stability: 50 } },
      { gid: 'deleted.card', due: NOW - 1, updated: NOW, state: { reps: 3, stability: 30 } },
    ];

    const stats = calculateCardStats(rows, validGids, NOW);
    expect(stats.dueCount).toBe(2);
    expect(stats.matureCount).toBe(1);
    expect(stats.streak).toBe(2);
    expect(stats.reviewedRows.map((row) => row.gid)).toEqual(['lecture.a', 'lecture.b']);
  });

  it('returns a zero streak when the last review was more than one day ago', () => {
    const validGids = new Map([['lecture.a', 'lecture']]);
    const old = NOW - 2 * DAY;
    expect(calculateCardStats([
      { gid: 'lecture.a', due: NOW + DAY, updated: old, state: { reps: 1, stability: 3 } },
    ], validGids, NOW).streak).toBe(0);
  });
});
