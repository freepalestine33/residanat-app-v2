export interface QcmBankOption {
  l: string;
  t: string;
  c: boolean;
}

export interface QcmBankEntry {
  id: number;
  bank_id: number;
  otr_number: number | null;
  module: string;
  chapter: string;
  context: string | null;
  star: boolean;
  corrected: boolean;
  stem: string;
  options: QcmBankOption[];
  justification: string | null;
  sources: string[];
}

const FULL_SELECT = 'id,bank_id,otr_number,module,chapter,context,star,corrected,stem,options,justification,sources';

function supabaseRestUrl(): string | null {
  const url = import.meta.env.VITE_SUPABASE_URL;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return `${url.replace(/\/+$/, '')}/rest/v1/qcm_bank`;
}

function restHeaders(key: string): Record<string, string> {
  return { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' };
}

async function qcmFetch(path: string): Promise<unknown> {
  const base = supabaseRestUrl();
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (!base || !key) throw new Error('Supabase non configuré.');
  const response = await fetch(`${base}?${path}`, { headers: restHeaders(key) });
  if (!response.ok) throw new Error(`Banque QCM indisponible (${response.status}).`);
  return response.json();
}

async function qcmFetchAll(params: URLSearchParams): Promise<QcmBankEntry[]> {
  const pageSize = 500;
  const rows: QcmBankEntry[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const pageParams = new URLSearchParams(params);
    pageParams.set('limit', String(pageSize));
    pageParams.set('offset', String(offset));
    const data = await qcmFetch(pageParams.toString());
    if (!Array.isArray(data)) throw new Error('La banque QCM a renvoyé un format inattendu.');
    rows.push(...data as QcmBankEntry[]);
    if (data.length < pageSize) return rows;
  }
}

/** Questions complètes d'un sujet OTR (pour guider la génération IA). */
export async function fetchQcmByOtr(otrNumber: number, limit = 60): Promise<QcmBankEntry[]> {
  const params = new URLSearchParams({
    select: FULL_SELECT,
    otr_number: `eq.${otrNumber}`,
    corrected: 'eq.true',
    order: 'star.desc,bank_id.asc,id.asc',
    limit: String(limit),
  });
  const data = await qcmFetch(params.toString());
  return Array.isArray(data) ? (data as QcmBankEntry[]) : [];
}

function formatExamQuestion(q: QcmBankEntry): string {
  if (!Array.isArray(q.options) || !q.options.length) {
    throw new Error(`Le QCM #${q.bank_id} n’a pas de propositions exploitables.`);
  }
  const options = q.options
    .map((option) => `  ${option.l}. ${option.t} [${option.c ? 'vraie' : 'fausse'}]`)
    .join('\n');
  const sources = Array.isArray(q.sources) ? q.sources : [];
  const details = [
    `QCM #${q.bank_id} — ${q.module}${q.chapter ? ` / ${q.chapter}` : ''}`,
    q.context ? `Contexte : ${q.context}` : '',
    `Énoncé : ${q.stem}`,
    options,
    q.justification ? `Correction : ${q.justification}` : '',
    sources.length ? `Sources : ${sources.join(', ')}` : '',
  ].filter(Boolean);
  return details.join('\n');
}

/**
 * Returns all corrected QCM matching this course so generation can process them
 * in the same rate-limited batches as the professor's source material.
 */
export interface QcmExamContext {
  text: string;
  fullText: string;
  count: number;
  configured: boolean;
}

export async function fetchQcmExamContext(input: { otrNumber?: number; name?: string; topic?: string }): Promise<QcmExamContext> {
  if (!supabaseRestUrl()) return { text: '', fullText: '', count: 0, configured: false };
  let rows: QcmBankEntry[] = [];
  if (input.otrNumber) {
    const params = new URLSearchParams({
      select: FULL_SELECT,
      otr_number: `eq.${input.otrNumber}`,
      corrected: 'eq.true',
      order: 'star.desc,bank_id.asc',
    });
    rows = await qcmFetchAll(params);
  } else if (input.name || input.topic) {
    const tokens = `${input.topic ?? ''} ${input.name ?? ''}`
      .toLowerCase()
      .split(/[^a-z0-9À-ÿ]+/i)
      .filter((token) => token.length > 3);
    const uniqueTokens = [...new Set(tokens.flatMap((token) => [
      token,
      token.normalize('NFKD').replace(/[\u0300-\u036f]/g, ''),
    ]))].slice(0, 10);
    if (uniqueTokens.length) {
      const params = new URLSearchParams({
        select: FULL_SELECT,
        corrected: 'eq.true',
        order: 'star.desc,bank_id.asc,id.asc',
      });
      params.set('or', `(${uniqueTokens.map((token) => `chapter.ilike.*${token}*`).join(',')})`);
      rows = await qcmFetchAll(params);
    }
  }
  if (!rows.length) return { text: '', fullText: '', count: 0, configured: true };
  const formatContext = (questions: QcmBankEntry[]) => [
    '<banque_qcm>',
    `Questions corrigées correspondantes (${questions.length}). Traite chaque énoncé, proposition vraie ou fausse et correction comme une source à couvrir.`,
    ...questions.map(formatExamQuestion),
    '</banque_qcm>',
  ].join('\n\n');
  return {
    text: formatContext(rows.slice(0, 12)),
    fullText: formatContext(rows),
    count: rows.length,
    configured: true,
  };
}
