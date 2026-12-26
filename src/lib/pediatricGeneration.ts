/** Pure pediatric QCM packing helpers. No browser or Vite dependencies. */
export const PEDIATRIC_REQUEST_BUDGET = 6500;
export const PEDIATRIC_RESPONSE_RESERVE = 1100;

export function estimateGenerationTokens(value: string): number {
  return Math.ceil(value.length / 2.5);
}

function subjectOf(block: string): string {
  return block.match(/^\[([^\]]+)\]/)?.[1]?.trim().toLocaleLowerCase('fr') ?? '';
}

/** Keep same-subject QCMs together where the budget permits, splitting a long subject only at QCM boundaries. */
export function packPediatricQcmSource(
  source: string,
  promptTokens: number,
  responseReserve = PEDIATRIC_RESPONSE_RESERVE,
  budget = PEDIATRIC_REQUEST_BUDGET,
): string[] {
  if (!source.trim()) return [];
  const maxSourceTokens = budget - promptTokens - responseReserve;
  if (maxSourceTokens < 1) throw new Error('Le prompt pédiatrique dépasse le budget de génération.');
  const maxChars = Math.floor(maxSourceTokens * 2.5);
  const blocks = source.split(/\n\n+/).filter(Boolean);
  const subjects = new Map<string, string[]>();
  const subjectOrder: string[] = [];
  for (const block of blocks) {
    const subject = subjectOf(block);
    if (!subjects.has(subject)) { subjects.set(subject, []); subjectOrder.push(subject); }
    subjects.get(subject)!.push(block);
  }
  const units: string[] = [];
  for (const subject of subjectOrder) {
    const group = subjects.get(subject)!;
    let chunk = '';
    for (const block of group) {
      const candidate = chunk ? `${chunk}\n\n${block}` : block;
      if (candidate.length > maxChars && chunk) { units.push(chunk); chunk = block; }
      else chunk = candidate;
      if (chunk.length > maxChars) {
        // A single exceptional QCM may exceed the limit; preserve all its text.
        units.push(chunk);
        chunk = '';
      }
    }
    if (chunk) units.push(chunk);
  }
  const parts: string[] = [];
  let current = '';
  for (const unit of units) {
    const candidate = current ? `${current}\n\n${unit}` : unit;
    if (candidate.length > maxChars && current) { parts.push(current); current = unit; }
    else current = candidate;
    if (current.length > maxChars) { parts.push(current); current = ''; }
  }
  if (current) parts.push(current);
  return parts;
}
