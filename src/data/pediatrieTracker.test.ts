import { describe, expect, it } from 'vitest';
import { pediatrieTracker } from './pediatrieTracker';

describe('pediatrics tracker', () => {
  it('contains all 50 topics in continuous tracker order', () => {
    const topics = pediatrieTracker.flatMap((folder) => folder.topics);
    expect(topics).toHaveLength(50);
    expect(topics.map((topic) => topic.number)).toEqual(
      Array.from({ length: 50 }, (_, index) => index + 1),
    );
  });
});
