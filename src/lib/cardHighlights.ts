export interface HighlightPart {
  text: string;
  highlighted: boolean;
}

export function splitHighlightedText(text: string, highlights: string[]): HighlightPart[] {
  const phrases = [...new Set(highlights.filter((phrase) => phrase.length > 0 && text.includes(phrase)))]
    .sort((left, right) => right.length - left.length);
  if (phrases.length === 0) return [{ text, highlighted: false }];

  const pattern = new RegExp(`(${phrases.map((phrase) => phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'g');
  return text.split(pattern).filter(Boolean).map((part) => ({
    text: part,
    highlighted: phrases.includes(part),
  }));
}
