import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchQcmExamContext } from './qcmBank';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('fetchQcmExamContext', () => {
  it('paginates through all matching bank entries and includes full answer details', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'test-key');

    const rows = Array.from({ length: 501 }, (_, index) => ({
      id: index + 1,
      bank_id: index + 1,
      otr_number: null,
      module: 'Pédiatrie',
      chapter: 'Fracture de l’enfant',
      context: null,
      star: false,
      corrected: true,
      stem: `Question ${index + 1}`,
      options: [{ l: 'A', t: `Proposition ${index + 1}`, c: true }],
      justification: `Correction ${index + 1}`,
      sources: [],
    }));
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      const offset = Number(url.searchParams.get('offset') ?? 0);
      const limit = Number(url.searchParams.get('limit') ?? 500);
      return new Response(JSON.stringify(rows.slice(offset, offset + limit)), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await fetchQcmExamContext({ name: 'Fracture enfant' });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.count).toBe(501);
    expect(result.fullText).toContain('QCM #501');
    expect(result.fullText).toContain('Proposition 501 [vraie]');
    expect(result.text).not.toContain('QCM #13');
  });
});
