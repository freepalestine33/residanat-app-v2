import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadPediatrieQcmContext } from './pediatrieQcm';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('loadPediatrieQcmContext', () => {
  it('uses the matching real questions as generation context without altering their answers', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      title: 'Banque QCM',
      version: '1',
      modules: [{
        id: 'neonatalogie',
        title: 'Néonatalogie',
        lectures: [{
          id: 'adaptation',
          title: "Troubles d'adaptation",
          sections: [{
            id: 'series-a',
            title: 'Série A',
            sourceId: 'source-a',
            sourceLabel: 'Annales',
            questions: [{
              id: 'q1',
              subject: 'Adaptation',
              question: 'Quel signe faut-il retenir ?',
              context: '',
              options: { A: 'Signe A', B: 'Signe B' },
              correctAnswers: ['B'],
              answerStatus: 'source',
              answerVerified: true,
              explanation: '',
              sources: [{ id: 'source-a', label: 'Annales' }],
              resources: [],
            }],
          }],
        }],
      }],
      resources: [],
    }), { status: 200 })));

    const context = await loadPediatrieQcmContext('NEONATALOGIE', 'Troubles d’adaptation');

    expect(context.count).toBe(1);
    expect(context.text).toContain('Quel signe faut-il retenir ?');
    expect(context.text).toContain('Réponses enregistrées : B (source)');
    expect(context.text).toContain('N’en crée pas de nouvelles');
  });
});
