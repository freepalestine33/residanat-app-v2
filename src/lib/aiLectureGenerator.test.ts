import { afterEach, describe, it, expect, vi } from 'vitest';
import {
  extractJsonFromAiResponse,
  generateLecture,
  generateLectureWithGroq,
  sanitizeLecturePayload,
  fitGroqRequest,
  GROQ_ON_DEMAND_TPM,
  MEDICAL_AI_PROMPT_TEMPLATE,
  splitSource,
  mergePediatricCards,
  findUncoveredPropositions,
} from './aiLectureGenerator';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('aiLectureGenerator', () => {
  describe('pediatric QCM-bank generation', () => {
    const bank = {
      title: 'Banque QCM',
      version: '1',
      modules: [{
        id: 'neonatalogie',
        title: 'Néonatalogie',
        lectures: [{
          id: 'infection-neonatale',
          title: 'Infection néonatale',
          sections: [{
            id: 'series-a',
            title: 'Série A',
            sourceId: 'source-a',
            sourceLabel: 'Annales',
            questions: [{
              id: 'qcm-1',
              subject: 'Infection néonatale',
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
    };

    it('generates directly from matching bank questions without a PDF or pasted text', async () => {
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(new Response(JSON.stringify(bank), { status: 200 }))
        .mockResolvedValueOnce(new Response(JSON.stringify({
          choices: [{
            finish_reason: 'stop',
            message: { content: JSON.stringify({
              keys: ['Signe à retenir'],
              cards: [{ id: 'c1', q: 'Quel signe ?', a: 'Signe B.' }],
              quiz: [],
              vf: [],
            }) },
          }],
        }), { status: 200 }));
      vi.stubGlobal('fetch', fetchMock);

      const result = await generateLecture({
        id: 'infection_neonatale',
        name: 'Infection néonatale',
        qcmTopic: 'NÉONATALOGIE',
        text: '',
        usePediatrieQcmBank: true,
      }, { provider: 'groq', apiKey: 'test-key' });

      expect(result.qcmQuestionsIncluded).toBe(1);
      expect(result.lecture.quiz).toEqual([]);
      expect(result.lecture.vf).toEqual([]);
      const request = JSON.parse(fetchMock.mock.calls[1][1].body);
      expect(request.messages[1].content).toContain('Quel signe faut-il retenir ?');
      expect(request.messages[1].content).toContain('Corrigé: B');
    });

    it('does not call the model when there are no matching QCMs and no source text', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ ...bank, modules: [] }), { status: 200 }),
      ));

      await expect(generateLecture({
        id: 'cours_vide',
        name: 'Cours absent',
        text: '',
        usePediatrieQcmBank: true,
      }, { provider: 'groq', apiKey: 'test-key' })).rejects.toThrow('aucun QCM pédiatrique correspondant');

      expect(fetch).toHaveBeenCalledTimes(1);
    });
  });

  describe('extractJsonFromAiResponse', () => {
    it('extracts clean JSON from raw text', () => {
      const raw = '{"schema": 1, "id": "test"}';
      const parsed = extractJsonFromAiResponse(raw);
      expect(parsed).toEqual({ schema: 1, id: 'test' });
    });

    it('extracts JSON surrounded by markdown code fences', () => {
      const raw = '```json\n{"schema": 1, "id": "test_fences"}\n```';
      const parsed = extractJsonFromAiResponse(raw);
      expect(parsed).toEqual({ schema: 1, id: 'test_fences' });
    });

    it('extracts JSON when AI includes conversational preamble and postamble', () => {
      const raw = 'Voici votre cours en JSON :\n{"schema": 1, "id": "test_preamble"}\nJ’espère que cela vous aidera.';
      const parsed = extractJsonFromAiResponse(raw);
      expect(parsed).toEqual({ schema: 1, id: 'test_preamble' });
    });

    it('throws error when no valid JSON object exists', () => {
      expect(() => extractJsonFromAiResponse('Désolé, je ne peux pas.')).toThrow();
    });
  });

  describe('sanitizeLecturePayload', () => {
    it('sanitizes and fixes incomplete model outputs into valid LectureSchema', () => {
      const raw = {
        name: 'Cours de test',
        keys: ['Point 1', 'Point 2'],
        contrasts: ['Piège 1'],
        cards: [
          { id: 'c1', q: 'Définition ?', a: 'Boiterie' },
        ],
        quiz: [
          {
            id: 'q1',
            q: 'Quel est le diagnostic ?',
            opts: [
              { t: 'Choix A', ok: true },
              { t: 'Choix B', ok: false },
            ],
            // Missing cards link
          },
        ],
        vf: [
          {
            id: 'vf1',
            s: 'Le rhume de hanche est fébrile.',
            a: false,
            w: 'Il est apyrétique.',
            // Missing cards link
          },
        ],
      };

      const input = {
        id: 'test_course',
        name: 'Cours de test',
        otrNumber: 11,
        text: 'dummy text',
      };

      const lecture = sanitizeLecturePayload(raw, input);
      expect(lecture.schema).toBe(1);
      expect(lecture.id).toBe('test_course');
      expect(lecture.otrNumber).toBe(11);
      expect(lecture.cards.length).toBe(1);
      expect(lecture.quiz[0].cards).toContain('c1');
      expect(lecture.vf[0].cards).toContain('c1');
    });

    it('creates a fallback card if the AI returned empty cards array', () => {
      const raw = {
        name: 'Test Course',
        keys: ['Fact 1'],
        quiz: [
          {
            q: 'Question ?',
            opts: [{ t: 'A', ok: true }, { t: 'B', ok: false }],
          },
        ],
      };

      const input = {
        id: 'test_course',
        name: 'Test Course',
        text: 'dummy',
      };

      const lecture = sanitizeLecturePayload(raw, input);
      expect(lecture.cards.length).toBeGreaterThan(0);
      expect(lecture.quiz[0].cards.length).toBeGreaterThan(0);
    });

    it('keeps pediatric generation focused on keys and cards instead of generated questions', () => {
      const lecture = sanitizeLecturePayload({
        keys: ['Repère clinique'],
        cards: [{ id: 'c1', q: 'Repère ?', a: 'Réponse issue du cours.' }],
        quiz: [{ id: 'q1', q: 'Question inventée', opts: [{ t: 'A', ok: true }, { t: 'B', ok: false }] }],
        vf: [{ id: 'vf1', s: 'Affirmation inventée', a: true, w: 'Explication' }],
      }, {
        id: 'pediatrie_test',
        name: 'Cours de pédiatrie',
        text: 'Contenu source',
        usePediatrieQcmBank: true,
      });

      expect(lecture.keys).toEqual(['Repère clinique']);
      expect(lecture.cards).toHaveLength(1);
      expect(lecture.quiz).toEqual([]);
      expect(lecture.vf).toEqual([]);
    });
  });

  describe('fitGroqRequest', () => {
    const system = 'Tu es un assistant expert en pédagogie médicale pour le concours de résidanat. Tu réponds obligatoirement par un JSON valide.';
    const before = `${MEDICAL_AI_PROMPT_TEMPLATE}\n\n<metadata>\nTitre du cours attendu : Boiterie\n</metadata>\n\n<texte_source>\n`;
    const after = '\n</texte_source>\n\nReste concis. Réponds uniquement par l\'objet JSON :';

    it('keeps a short course under the Groq 8000 token ceiling', () => {
      const source = 'QCM. La boiterie de hanche chez l’enfant oriente vers une épiphysiolyse. '.repeat(30);
      const plan = fitGroqRequest({ system, before, after, source });
      expect(plan.truncated).toBe(false);
      expect(plan.maxTokens).toBeLessThan(8000);
      expect(plan.estimatedInputTokens + plan.maxTokens).toBeLessThanOrEqual(GROQ_ON_DEMAND_TPM - 500);
    });

    it('truncates a long PDF so prompt plus reserved completion still fits', () => {
      const source = 'Signe clinique, seuil et conduite à tenir. '.repeat(20000);
      const plan = fitGroqRequest({ system, before, after, source });
      expect(plan.truncated).toBe(true);
      expect(plan.estimatedInputTokens + plan.maxTokens).toBeLessThanOrEqual(GROQ_ON_DEMAND_TPM - 500);
      expect(plan.source.length).toBeLessThan(source.length);
    });

    describe('splitSource', () => {
      it('processes the entire source across as many chunks as needed', () => {
        const source = Array.from({ length: 19 }, (_, index) => `Source paragraph ${index + 1}.`).join('\n');
        const chunks = splitSource(source, 30);

        expect(chunks.length).toBeGreaterThan(3);
        expect(chunks.join('')).toBe(source);
        expect(chunks.every((chunk) => chunk.length <= 30)).toBe(true);
      });

      it('handles a single long line without dropping any characters', () => {
        const source = 'fact '.repeat(40);
        const chunks = splitSource(source, 25);

        expect(chunks.join('')).toBe(source);
      });
    });

    it('waits 61 seconds between Groq requests and splits a truncated passage without dropping it', async () => {
      vi.useFakeTimers();
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(new Response(JSON.stringify({
          choices: [{ finish_reason: 'length', message: { content: '{}' } }],
        }), { status: 200 }))
        .mockImplementation(async () => new Response(JSON.stringify({
          choices: [{
            finish_reason: 'stop',
            message: { content: JSON.stringify({ cards: [{ id: 'c1', q: 'Notion ?', a: 'Réponse' }] }) },
          }],
        }), { status: 200 }));
      vi.stubGlobal('fetch', fetchMock);

      const generation = generateLectureWithGroq({
        id: 'test_groq',
        name: 'Cours test',
        text: 'Notion clinique. '.repeat(8),
      }, { apiKey: 'test-key' });

      await vi.advanceTimersByTimeAsync(0);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(60_999);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(61_000);

      const result = await generation;
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(result.lecture.cards).toHaveLength(2);
      const retriedSource = fetchMock.mock.calls.slice(1).map(([, request]) => {
        const prompt = JSON.parse(request.body).messages[1].content;
        const sourceStart = prompt.indexOf('<texte_source>\n') + '<texte_source>\n'.length;
        const sourceEnd = prompt.indexOf('\n</texte_source>', sourceStart);
        return prompt.slice(sourceStart, sourceEnd);
      }).join('');
      expect(retriedSource).toBe('Notion clinique. '.repeat(8));
      expect(result.warnings).toContain(
        'Un passage trop dense a été subdivisé pour éviter de perdre des notions dans une réponse tronquée.',
      );
    });

    it('keeps retrying Groq rate limits after the 61-second wait until generation succeeds', async () => {
      vi.useFakeTimers();
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'rate limit' } }), { status: 429 }))
        .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'rate limit' } }), { status: 429 }))
        .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'rate limit' } }), { status: 429 }))
        .mockResolvedValueOnce(new Response(JSON.stringify({
          choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
            keys: ['Idée couverte'],
            cards: [{ id: 'c1', q: 'Quel point ?', a: 'Le point extrait du cours.' }],
          }) } }],
        }), { status: 200 }));
      vi.stubGlobal('fetch', fetchMock);

      const progress: string[] = [];
      const generation = generateLectureWithGroq({
        id: 'test_retry',
        name: 'Cours test',
        text: 'Source médicale courte.',
      }, { apiKey: 'test-key', onProgress: (message) => progress.push(message) });

      await vi.advanceTimersByTimeAsync(0);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(61_000);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(61_000);
      expect(fetchMock).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(61_000);
      const result = await generation;

      expect(fetchMock).toHaveBeenCalledTimes(4);
      expect(result.lecture.cards[0].a).toBe('Le point extrait du cours.');
      expect(progress.filter((message) => message.includes('reprendra automatiquement'))).toHaveLength(3);
    });
  });

  describe('pediatric card consolidation', () => {
    it('merges six short cards on one topic and preserves all numbers', () => {
      const cards = [
        ['risque', '2 facteurs'], ['âge', '3 jours'], ['seuil', '5 mg/L'],
        ['dose', '7 mg/kg'], ['exception', '8 heures'], ['piège', '9 signes'],
      ].map(([q, a], i) => ({ id: `c${i}`, type: 'basic' as const, topic: 'Infection néonatale', q, a }));
      const result = mergePediatricCards(cards);
      expect(result).toHaveLength(1);
      for (const n of ['2', '3', '5', '7', '8', '9']) expect(result[0].a).toContain(n);
      console.log(`BEFORE ${JSON.stringify(cards.map(({ q, a }) => ({ q, a })))}\nAFTER ${JSON.stringify(result.map(({ q, a }) => ({ q, a })))}`);
    });

    it('keeps six aspects on one topic as six cards and cleans option bullets', () => {
      const aspects = ['définition', 'épidémiologie', 'clinique', 'examens', 'traitement', 'surveillance'];
      const cards = aspects.map((aspect, i) => ({ id: `c${i}`, type: 'basic' as const,
        topic: `Ictère néonatal : ${aspect}`, q: `Ictère néonatal : ${aspect} ?`,
        a: i === 0 ? 'C. Proposition incorrecte\n• Critère retenu' : `Fait ${aspect}` }));
      const result = mergePediatricCards(cards);
      expect(result).toHaveLength(6);
      expect(result[0].a).not.toContain('C.');
      expect(result[0].a).toContain('Critère retenu');
    });

    it('keeps a 41-QCM mock in the requested 30–50 card range', () => {
      const aspects = ['définition', 'épidémiologie', 'facteurs de risque', 'physiopathologie', 'clinique', 'examens', 'diagnostic différentiel', 'traitement', 'surveillance', 'complications', 'pronostic', 'prévention', 'pièges'];
      const cards = Array.from({ length: 41 }, (_, i) => {
        const aspect = aspects[i % aspects.length];
        const topic = ['Ictère néonatal', 'Infection néonatale', 'Sepsis néonatal'][i % 3];
        return { id: `c${i}`, type: 'basic' as const, topic: `${topic} : ${aspect}`, q: `${topic} : ${aspect} ?`, a: `Critère distinct ${i}` };
      });
      const result = mergePediatricCards(cards);
      expect(result.length).toBeGreaterThanOrEqual(30);
      expect(result.length).toBeLessThanOrEqual(50);
    });

    it.each([
      { topic: 'Infection néonatale : facteurs de risque', bullets: ['Prématurité à 34 SA', 'Rupture des membranes >18 h', 'Fièvre maternelle à 38 °C', 'Colonisation B streptocoque'] },
      { topic: 'Infection néonatale : diagnostic', bullets: ['Hémoculture avant antibiothérapie', 'CRP >10 mg/L', 'NFS à 12 h de vie', 'Ponction lombaire si signes neurologiques'] },
      { topic: 'Infection néonatale : traitement', bullets: ['Ampicilline 100 mg/kg/j', 'Gentamicine 5 mg/kg/j', 'Durée 7 jours si bactériémie', 'Adapter aux résultats microbiologiques'] },
      { topic: 'Infection néonatale : pièges', bullets: ['Absence de fièvre n’exclut pas le diagnostic', 'Traitement immédiat si choc', 'Prélèvements avant la 1re dose', 'Réévaluer à 48 h'] },
    ])('keeps every numeric fact while merging $topic', ({ topic, bullets }) => {
      const cards = bullets.map((a, index) => ({ id: `before-${index}`, type: 'basic' as const, topic, q: `${topic} : point ${index + 1} ?`, a }));
      const after = mergePediatricCards(cards);
      expect(after).toHaveLength(1);
      const numbers = [...new Set(bullets.flatMap((bullet) => bullet.match(/\d+(?:[.,]\d+)?/g) ?? []))];
      for (const number of numbers) expect(after[0].a).toContain(number);
      console.log(`BEFORE ${JSON.stringify(cards.map(({ q, a }) => ({ q, a })))}\nAFTER ${JSON.stringify(after.map(({ q, a }) => ({ q, a })))}`);
    });
  });

  it('keeps one request per QCM passage and adds matching PDF excerpts', async () => {
    const { buildPediatricPassages } = await import('./aiLectureGenerator');
    const qcm = (i: number) => `[sujet ${i}]\nQuestion ${i} sur la bilirubine ?\n${'A. proposition détaillée. '.repeat(40)}`;
    const qcms = Array.from({ length: 30 }, (_, i) => qcm(i)).join('\n\n');
    const course = `${'La bilirubine libre est neurotoxique. '.repeat(30)}${'Texte sans rapport. '.repeat(2000)}`;
    const alone = buildPediatricPassages(qcms, 700);
    const parts = buildPediatricPassages(`<cours_professeur>\n${course}\n</cours_professeur>\n\n${qcms}`, 700);
    expect(parts.length).toBeLessThan(alone.length * 2);
    expect(parts.every((p) => p.includes('neurotoxique') && p.length <= (7500 - 3200 - 700 - 800) * 2.5 + 100)).toBe(true);
    for (let i = 0; i < 30; i++) expect(parts.join('\n')).toContain(`Question ${i} sur`);
  });

  it('offers only propositions not already represented by generated cards', () => {
    expect(findUncoveredPropositions('A. Infection présente\nB. Dose 10 mg/kg', [
      { id: 'c1', type: 'basic', topic: 'Infection', q: 'Infection ?', a: 'Infection présente.' },
    ])).toEqual(['B. Dose 10 mg/kg']);
  });

  it('resumes at the saved part and calls the mocked Groq client only for remaining work', async () => {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    });
    const text = `[topic]\n${'Information clinique répétée. '.repeat(200)}\n\n[topic]\n${'Autre information clinique répétée. '.repeat(200)}`;
    const input = { id: 'resume_test', name: 'Test pédiatrie', text, usePediatrieQcmBank: true };
    const existing = sanitizeLecturePayload({ cards: [{ id: 'c1', topic: 'Avant', q: 'Carte précédente ?', bullets: ['Fait conservé'] }], quiz: [], vf: [] }, input);
    // Derive the same deterministic chunks used by generation, then checkpoint after part one.
    const beforeAfter = (await import('./aiLectureGenerator')).groqPromptParts(input);
    const fit = fitGroqRequest({ system: 'Tu es un expert en pédagogie médicale et en QCM de résidanat. Priorité aux pièges et aux notions qui tombent en examen. Tu réponds obligatoirement par un JSON valide.', ...beforeAfter, source: text });
    const { buildPediatricPassages } = await import('./aiLectureGenerator');
    const parts = buildPediatricPassages(text, fit.estimatedInputTokens - Math.ceil(fit.source.length / 2.5));
    expect(parts.length).toBeGreaterThan(1);
    storage.set('lecture-progress:v2:resume_test', JSON.stringify({ parts, index: 1, lectures: [existing] }));
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ cards: [{ id: 'c1', topic: 'Suite', q: 'Suite ?', bullets: ['Fait après reprise'] }], quiz: [], vf: [] }) } }] }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await generateLectureWithGroq(input, { apiKey: 'mock-key' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.lecture.cards.map((card) => card.a)).toContain('Fait conservé');
    expect(result.lecture.cards.map((card) => card.a)).toContain('Fait après reprise');
    expect(result.resumedFromSavedParts).toBe(true);
  });

  it('ignores progress saved under the pre-merge-fix key', async () => {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    });
    const text = 'QCM 1. Information clinique concise.';
    const input = { id: 'legacy_resume', name: 'Test pédiatrie', text, usePediatrieQcmBank: true };
    const stale = sanitizeLecturePayload({ cards: [{ id: 'c1', topic: 'Ancienne fusion', q: 'Carte obsolète ?', bullets: ['Fait obsolète'] }] }, input);
    const { groqPromptParts } = await import('./aiLectureGenerator');
    const prompt = groqPromptParts(input);
    const fit = fitGroqRequest({ system: 'Tu es un expert en pédagogie médicale.', ...prompt, source: text });
    const { packPediatricQcmSource } = await import('./pediatricGeneration');
    const parts = packPediatricQcmSource(text, fit.estimatedInputTokens - Math.ceil(fit.source.length / 2.5), 2000, 6500);
    storage.set('lecture-progress:legacy_resume', JSON.stringify({ parts, index: 0, lectures: [stale] }));
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ cards: [{ id: 'c1', topic: 'Nouvelle', q: 'Carte ?', bullets: ['Fait neuf'] }], quiz: [], vf: [] }) } }] }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await generateLectureWithGroq(input, { apiKey: 'mock-key' });
    expect(result.resumedFromSavedParts).toBe(false);
    expect(result.lecture.cards.map(card => card.a)).not.toContain('Fait obsolète');
  });
});
