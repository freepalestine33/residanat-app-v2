import { describe, expect, it } from 'vitest';
import { splitHighlightedText } from './cardHighlights';

describe('splitHighlightedText', () => {
  it('marks each exact occurrence of selected phrases', () => {
    expect(splitHighlightedText('Atrial fibrillation is an arrhythmia.', ['arrhythmia', 'Atrial'])).toEqual([
      { text: 'Atrial', highlighted: true },
      { text: ' fibrillation is an ', highlighted: false },
      { text: 'arrhythmia', highlighted: true },
      { text: '.', highlighted: false },
    ]);
  });

  it('prefers longer overlapping phrases and ignores phrases not in the text', () => {
    expect(splitHighlightedText('heart failure', ['heart', 'heart failure', 'missing'])).toEqual([
      { text: 'heart failure', highlighted: true },
    ]);
  });
});
