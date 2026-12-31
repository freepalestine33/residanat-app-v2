import { LectureSchema, type Lecture } from './schema';
import { fetchQcmExamContext } from './qcmBank';
import { loadPediatrieQcmContext } from '../data/pediatrieQcm';
import { packPediatricQcmSource } from './pediatricGeneration';

export type AiProvider = 'gemini' | 'groq' | 'openrouter' | 'openai';

export interface GenerateLectureOptions {
  provider?: AiProvider;
  apiKey?: string;
  model?: string;
  endpoint?: string;
  isMcqFocused?: boolean;
  /** Bloc « questions d'annales » de la banque QCM OTR, injecté dans le prompt. */
  examContext?: string;
  onProgress?: (message: string) => void;
}

export interface GenerateLectureInput {
  text: string;
  id: string;
  name: string;
  otrNumber?: number;
  qcmTopic?: string;
  usePediatrieQcmBank?: boolean;
}

export interface GenerateLectureResult {
  lecture: Lecture;
  warnings: string[];
  qcmQuestionsIncluded?: number;
  resumedFromSavedParts?: boolean;
}

export const MEDICAL_AI_PROMPT_TEMPLATE = `Tu es un expert en pédagogie médicale et en QCM de résidanat (programme officiel ECN, en français).
Transforme le document fourni en un cours interactif (cards + quiz + vrai/faux) rigoureux, fidèle à la source et optimisé pour le concours.
OBJECTIF : après révision des "cards" + "quiz" + "vf", l'étudiant doit pouvoir répondre à ~95 % des QCM du sujet. Priorité absolue à ce qui TOMBE en QCM : pièges, définitions discriminantes, chiffres, classifications, traitements de 1re intention, faux classiques.

Règle 1 — Langue : français médical précis, terminologie exacte, orthographe soignée.

Règle 2 — Fidélité absolue : base-toi UNIQUEMENT sur le texte fourni. N'invente AUCUN seuil, dose, pourcentage, classification ou indication absent de la source. Si une donnée est absente ou ambiguë, omets-la plutôt que d'extrapoler. Si le document est un recueil de QCM / annales, extrais chaque question fidèlement (propositions vraies et fausses, explication détaillée).

Règle 3 — Focus QCM : privilégie ce qui est répété, les items « sauf une » et les pièges de formulation. Mets en avant : définitions discriminantes, critères diagnostiques, traitement de 1re intention, complications classiques, diagnostics différentiels, signes radio/cliniques discriminants.

Règle 4 — "cards" (EXIGENCE DE COMPLÉTUDE — la plus importante) :
- Après UNE SEULE lecture attentive de l'ensemble des "cards", l'étudiant doit pouvoir répondre à au moins 95 % des QCM et vrai/faux du cours.
- Une idée testable par carte ; chaque carte est autosuffisante (compréhensible sans le texte source ni une autre carte).
- Formule les questions en rappel actif (« Définition / critère / traitement de… ? »), jamais de simples titres vagues.
- Nombre flexible selon la richesse du sujet : souvent 15 à 30 cartes, davantage si la banque est riche ; au moins 12 pour un court extrait.
- Couvre toutes les notions testables : définitions, épidémiologie, physiopathologie, clinique (signes, sémiologie), paraclinique, diagnostic positif et différentiel, critères/scores, traitement (posologies exactes si présentes), complications, pronostic, étiologies, facteurs de risque, chiffres et pièges clés.
- Utilise "type": "contrast" pour les cartes qui opposent deux entités ou démasquent un piège.

Règle 5 — "quiz" (QCM OBLIGATOIRES) :
- Vraie multi-sélection : le nombre de bonnes réponses varie d'une question à l'autre (souvent 1 à 3). NE PAS mettre systématiquement le même nombre de "ok": true ; au moins une proposition correcte par question.
- 4 à 5 propositions par question (5 de préférence) ; distracteurs plausibles (formulations inversées, confusions de classement), jamais absurdes.
- Chaque question DOIT référencer "cards": [ids existants] ; chaque proposition peut préciser "c": [ids].
- Justification didactique centrée sur le piège dans "explain".

Règle 6 — "vf" (Vrai/Faux — OBLIGATOIRE, TOUJOURS généré, même hors QCM) :
- Produis TOUJOURS une liste "vf" non vide (au minimum 5 affirmations, idéalement 8 à 12), quel que soit le type de document (même cours narratif ou théorique).
- Affirmations nettes, cliniquement vérifiables et sans ambiguïté, style banque d'examen ; mélange vraies et fausses à parts à peu près égales.
- Vise les pièges du concours : exceptions, seuils, chiffres, contre-indications, « toujours / jamais », diagnostics différentiels.
- Chaque item DOIT référencer "cards": [ids existants].
- Si "a": false, "w" donne la correction ; sinon "w" justifie brièvement la réponse.

Règle 7 — "contrasts" : confusions typiques du concours, du type A ≠ B, fréquent ≠ rare, 1re intention ≠ 2e recours.

Règle 8 — "keys" : l'essentiel à savoir « avant tout », formulé pour coller directement aux QCM.

Méthode interne (à suivre avant de rédiger) :
1. Repérer les thèmes à forte densité QCM.
2. Lister les pièges et faux classiques.
3. Créer les cartes prioritaires sur ces thèmes.
4. Construire "quiz" et "vf" qui retravaillent explicitement ces cartes.
5. Vérifier la couverture : un étudiant maîtrisant cards + quiz + vf doit réussir l'essentiel de la banque.

Retourne STRICTEMENT et UNIQUEMENT un objet JSON valide conforme à la structure suivante (aucun bloc markdown, aucun texte avant ou après) :
{
  "schema": 1,
  "id": "identifiant_stable",
  "name": "Titre officiel du cours",
  "keys": [
    "Point clé 1 incontournable pour le concours",
    "Point clé 2..."
  ],
  "contrasts": [
    "Piège classique / Diagnostic différentiel majeur / Distinction clinique"
  ],
  "cards": [
    {
      "id": "c1",
      "type": "basic",
      "q": "Question de révision courte et ciblée",
      "a": "Réponse précise et synthétique",
      "src": "Section / p. X"
    }
  ],
  "quiz": [
    {
      "id": "q1",
      "q": "Énoncé du QCM médical",
      "src": "Section / p. X",
      "cards": ["c1"],
      "explain": "Justification médicale détaillée de la ou des bonnes réponses.",
      "opts": [
        { "t": "Proposition A (correcte)", "ok": true, "c": ["c1"] },
        { "t": "Proposition B (fausse mais plausible)", "ok": false },
        { "t": "Proposition C (fausse mais plausible)", "ok": false },
        { "t": "Proposition D (fausse mais plausible)", "ok": false },
        { "t": "Proposition E (correcte)", "ok": true }
      ]
    }
  ],
  "vf": [
    {
      "id": "vf1",
      "s": "Affirmation clinique vraie et vérifiable dans le cours",
      "a": true,
      "w": "Explication médicale de la réponse.",
      "cards": ["c1"]
    },
    {
      "id": "vf2",
      "s": "Affirmation clinique fausse (piège classique du concours)",
      "a": false,
      "w": "Explication médicale de pourquoi c'est faux.",
      "cards": ["c1"]
    }
  ]
}`;

export const PEDIATRIE_QCM_BANK_INSTRUCTION = `RÈGLE PRIORITAIRE PÉDIATRIE. Une banque de QCM réels est déjà dans l’application :
- Produis uniquement les "keys" et les "cards". Retourne obligatoirement "quiz": [] et "vf": [].
- Chaque carte sert à répondre aux QCM : transforme chaque proposition (vraie ou fausse) des QCM du passage en fait à retenir. Pour une proposition fausse, écris le fait correct et signale le piège.
- Une carte par notion précise (un critère, un seuil, un traitement, un examen, une complication…). Ne regroupe jamais tout un sujet en une seule carte. 1 à 6 bullets par carte.
- Ne recopie pas les QCM et n’en invente aucun. Préserve tous les nombres, âges, seuils, doses et exceptions.
- <extraits_cours> (si présent) vient du PDF du cours : utilise-le pour expliquer et compléter les notions testées.
- Le corrigé marqué "(non vérifié)" est incertain : signale-le dans la carte. N’ajoute aucune information médicale absente des sources.`;

function getPromptTemplate(input: GenerateLectureInput): string {
  return input.usePediatrieQcmBank
    ? `Tu transformes une banque de QCM pédiatriques en cartes de révision, en français. Sources seulement, aucune invention. JSON strict: {"schema":1,"id":"...","name":"...","keys":[],"contrasts":[],"cards":[{"id":"c1","topic":"...","q":"... ?","bullets":["..."]}],"quiz":[],"vf":[]}\n\n${PEDIATRIE_QCM_BANK_INSTRUCTION}`
    : MEDICAL_AI_PROMPT_TEMPLATE;
}

/**
 * Normalizes and fixes common model schema mismatches before strict Zod parsing.
 */
export function sanitizeLecturePayload(raw: any, input: GenerateLectureInput): Lecture {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Le modèle n’a pas renvoyé d’objet JSON valide.');
  }

  const id = (raw.id && typeof raw.id === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(raw.id))
    ? raw.id
    : input.id;
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : input.name;
  const otrNumber = typeof raw.otrNumber === 'number' ? raw.otrNumber : input.otrNumber;

  const rawCards = Array.isArray(raw.cards) ? raw.cards : [];
  const cards = rawCards.map((c: any, index: number) => ({
    id: typeof c.id === 'string' && c.id.trim() ? c.id.trim() : `c${index + 1}`,
    type: c.type === 'contrast' ? ('contrast' as const) : ('basic' as const),
    q: typeof c.q === 'string' ? c.q.trim() : `Question ${index + 1}`,
    a: Array.isArray(c.bullets) ? c.bullets.filter((x: unknown) => typeof x === 'string').join('\n• ')
      : typeof c.a === 'string' ? c.a.trim() : '',
    ...(typeof c.topic === 'string' && c.topic.trim() ? { topic: c.topic.trim() } : {}),
    ...(c.src ? { src: String(c.src).trim() } : {}),
    ...(typeof c.freq === 'number' ? { freq: c.freq } : {}),
  })).filter((c: any) => c.q && c.a);

  // If the model produced no cards, generate fallback cards from quiz/keys
  if (!cards.length) {
    cards.push({
      id: 'c1',
      type: 'basic' as const,
      q: `${name} : notions à revoir ?`,
      a: Array.isArray(raw.keys) && raw.keys.length
        ? raw.keys.join('\n• ')
        : 'Revoir l’ensemble des notions clés du cours.',
      src: 'Généralités',
    });
  }

  const validCardIds = new Set(cards.map((c: any) => c.id));
  const fallbackCardId = cards[0].id;

  const rawQuiz = input.usePediatrieQcmBank ? [] : Array.isArray(raw.quiz) ? raw.quiz : [];
  const quiz = rawQuiz.map((q: any, index: number) => {
    const rawOpts = Array.isArray(q.opts) ? q.opts : [];
    let opts = rawOpts.map((opt: any) => ({
      t: typeof opt.t === 'string' ? opt.t.trim() : '',
      ok: Boolean(opt.ok),
      ...(Array.isArray(opt.c)
        ? { c: opt.c.filter((cid: string) => validCardIds.has(cid)) }
        : {}),
    })).filter((opt: any) => opt.t);

    if (opts.length < 2) {
      opts = [
        { t: 'Proposition exacte', ok: true },
        { t: 'Proposition inexacte', ok: false },
      ];
    }
    // Ensure at least one option is true
    if (!opts.some((opt: any) => opt.ok)) {
      opts[0].ok = true;
    }

    const linkedCards = Array.isArray(q.cards)
      ? q.cards.filter((cid: string) => validCardIds.has(cid))
      : [];
    if (!linkedCards.length) {
      linkedCards.push(fallbackCardId);
    }

    return {
      id: typeof q.id === 'string' && q.id.trim() ? q.id.trim() : `q${index + 1}`,
      q: typeof q.q === 'string' ? q.q.trim() : `Question ${index + 1}`,
      explain: typeof q.explain === 'string' ? q.explain.trim() : '',
      src: typeof q.src === 'string' ? q.src.trim() : undefined,
      cards: linkedCards,
      opts,
    };
  }).filter((q: any) => q.q);

  const rawVf = input.usePediatrieQcmBank ? [] : Array.isArray(raw.vf) ? raw.vf : [];
  const vf = rawVf.map((v: any, index: number) => {
    const linkedCards = Array.isArray(v.cards)
      ? v.cards.filter((cid: string) => validCardIds.has(cid))
      : [];
    if (!linkedCards.length) {
      linkedCards.push(fallbackCardId);
    }

    return {
      id: typeof v.id === 'string' && v.id.trim() ? v.id.trim() : `vf${index + 1}`,
      s: typeof v.s === 'string' ? v.s.trim() : `Affirmation ${index + 1}`,
      a: Boolean(v.a),
      w: typeof v.w === 'string' ? v.w.trim() : '',
      cards: linkedCards,
    };
  }).filter((v: any) => v.s);

  const keys = Array.isArray(raw.keys)
    ? raw.keys.filter((k: any) => typeof k === 'string' && k.trim()).map((k: string) => k.trim())
    : [];
  const contrasts = Array.isArray(raw.contrasts)
    ? raw.contrasts.filter((c: any) => typeof c === 'string' && c.trim()).map((c: string) => c.trim())
    : [];

  const candidate = {
    schema: 1 as const,
    id,
    name,
    ...(otrNumber ? { otrNumber } : {}),
    keys,
    contrasts,
    cards,
    quiz,
    vf,
  };

  return LectureSchema.parse(candidate);
}

/**
 * Extracts JSON text from raw AI response that may contain Markdown or codeblocks.
 */
export function extractJsonFromAiResponse(rawText: string): unknown {
  let cleaned = rawText.trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  }

  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end < 0 || end <= start) {
    throw new Error('L’IA n’a pas renvoyé de bloc JSON valide.');
  }

  const jsonSubstring = cleaned.substring(start, end + 1);
  return JSON.parse(jsonSubstring);
}

function buildPrompt(input: GenerateLectureInput, isMcqFocused?: boolean, examContext?: string): string {
  return `${getPromptTemplate(input)}

<metadata>
Titre du cours attendu : ${input.name}
Identifiant : ${input.id}
${input.otrNumber ? `Sujet OTR N° ${input.otrNumber}` : ''}
${isMcqFocused && !input.usePediatrieQcmBank ? 'Attention : Le document source contient des QCM / questions d’examen. Extrais-les fidèlement.' : ''}
</metadata>
${examContext ? `\n${examContext}\n` : ''}
<texte_source>
${input.text.slice(0, 180000)}
</texte_source>

Génère dès maintenant l'objet JSON du cours interactif. Réponds uniquement par l'objet JSON :`;
}

/**
 * Generates an interactive lecture using Google Gemini API.
 */
export async function generateLectureWithGemini(
  input: GenerateLectureInput,
  options: GenerateLectureOptions
): Promise<GenerateLectureResult> {
  const apiKey = options.apiKey?.trim();
  if (!apiKey) {
    throw new Error('Clé API Gemini manquante. Obtenez une clé gratuite sur https://aistudio.google.com/app/apikey');
  }

  const model = options.model || 'gemini-1.5-flash';
  const prompt = buildPrompt(input, options.isMcqFocused, options.examContext);

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [{ text: prompt }],
        },
      ],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.2,
        maxOutputTokens: 16000,
      },
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    let message = `Erreur Gemini (${response.status})`;
    try {
      const parsed = JSON.parse(errorBody);
      if (parsed.error?.message) {
        message = parsed.error.message;
        if (message.includes('suspended')) {
          message += ' — Ce projet Google Cloud est suspendu. Sur Google AI Studio, cliquez sur "Create API key" puis "Create API key in NEW project" (Nouveau projet). Ou utilisez Groq / OpenRouter ci-dessous.';
        }
      }
    } catch {
      message = errorBody.slice(0, 300);
    }
    throw new Error(`Google Gemini API : ${message}`);
  }

  const data = await response.json();
  const candidate = data.candidates?.[0];
  if (candidate?.finishReason === 'SAFETY') {
    throw new Error('La réponse a été bloquée par les filtres de sécurité Gemini.');
  }

  const rawContent = candidate?.content?.parts?.[0]?.text;
  if (!rawContent) {
    throw new Error('Gemini a renvoyé une réponse vide.');
  }

  const parsedJson = extractJsonFromAiResponse(rawContent);
  const lecture = sanitizeLecturePayload(parsedJson, input);
  return { lecture, warnings: [] };
}

const PEDIATRIC_RESPONSE_TOKENS = 3200;
const PEDIATRIC_TOTAL_TOKENS = 7500;
/** Cards wanted for one whole lecture, shared between the passages. */
export const PEDIATRIC_TARGET_CARDS = 40;
/** A longer wait than this means the daily quota is used up. */
const GROQ_MAX_WAIT_MS = 5 * 60_000;

/** Free on-demand budget for gpt-oss-120b and gpt-oss-20b. One request cannot exceed it. */
export const GROQ_ON_DEMAND_TPM = 8000;

const GROQ_SYSTEM_PROMPT =
  'Tu es un expert en pédagogie médicale et en QCM de résidanat. Priorité aux pièges et aux notions qui tombent en examen. Tu réponds obligatoirement par un JSON valide.';

/**
 * Conservative token estimate. Groq bills prompt tokens plus the reserved max_tokens,
 * and French medical text is denser than the usual 4 characters per token.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 2.5);
}

export interface GroqRequestFit {
  source: string;
  maxTokens: number;
  estimatedInputTokens: number;
  truncated: boolean;
}

/**
 * Keeps prompt tokens + reserved completion tokens under Groq's per-request TPM ceiling.
 * max_tokens is counted in full even when the model writes less, which is why a small
 * PDF was rejected at 9398 tokens with max_tokens set to 8000.
 */
export function fitGroqRequest(args: {
  system: string;
  before: string;
  after: string;
  source: string;
}): GroqRequestFit {
  const safety = 500;
  // Pediatric cards need a much smaller completion than the generic lecture
  // schema. Reserve that response first, then give the source the remainder.
  const pediatric = args.after.includes('cartes demandés');
  const desiredMaxTokens = pediatric ? PEDIATRIC_RESPONSE_TOKENS : 3200;
  const totalBudget = pediatric ? PEDIATRIC_TOTAL_TOKENS : GROQ_ON_DEMAND_TPM;
  const minimumMaxTokens = 900;
  const overhead = estimateTokens(`${args.system}\n${args.before}\n${args.after}`);
  let maxTokens = desiredMaxTokens;
  let sourceTokenBudget = totalBudget - safety - maxTokens - overhead;

  if (sourceTokenBudget < 250) {
    maxTokens = Math.max(minimumMaxTokens, totalBudget - safety - overhead - 250);
    sourceTokenBudget = totalBudget - safety - maxTokens - overhead;
  }

  if (sourceTokenBudget < 200 || maxTokens < 600) {
    throw new Error(
      'Le prompt dépasse le quota gratuit Groq (8 000 jetons par minute) avant le texte du cours. Collez un extrait plus court, ou utilisez Gemini.'
    );
  }

  const maxChars = Math.floor(sourceTokenBudget * 2.5);
  const truncated = args.source.length > maxChars;
  const source = truncated ? args.source.slice(0, maxChars) : args.source;
  const estimatedInputTokens = overhead + estimateTokens(source);
  maxTokens = Math.min(maxTokens, totalBudget - safety - estimatedInputTokens);
  if (maxTokens < 600) {
    throw new Error(
      'Le texte reste trop long pour le quota gratuit Groq (8 000 jetons par minute). Réduisez le PDF ou collez un extrait.'
    );
  }

  return { source, maxTokens, estimatedInputTokens, truncated };
}

export function groqPromptParts(input: GenerateLectureInput, isMcqFocused?: boolean): { before: string; after: string } {
  return {
    before: `${getPromptTemplate(input)}

<metadata>
Titre du cours attendu : ${input.name}
Identifiant : ${input.id}
${input.otrNumber ? `Sujet OTR N° ${input.otrNumber}` : ''}
${isMcqFocused && !input.usePediatrieQcmBank ? 'Attention : Le document source contient des QCM / questions d’examen. Extrais-les fidèlement.' : ''}
</metadata>
<texte_source>
`,
    after: input.usePediatrieQcmBank ? `
</texte_source>

Pour ce cours de pédiatrie, rends les points clés et les cartes demandés, sans aucun QCM ni vrai/faux. Réponds avec "quiz": [] et "vf": [].
Réponds uniquement par l'objet JSON :` : `
</texte_source>

Reste dans la limite de la réponse pour ce passage : jusqu'à 12 cartes, 6 QCM (chacun avec 4 à 5 propositions) et 8 affirmations vrai/faux. Il n'y a pas de limite globale au nombre de cartes : traite chaque passage et chaque notion testable sans en omettre.
Le champ "vf" est OBLIGATOIRE et doit contenir AU MINIMUM 5 affirmations (mélange de vraies et de fausses). Ne le laisse jamais vide.
Varie le nombre de bonnes réponses d'un QCM à l'autre (ne mets pas toujours le même nombre de "ok": true) et lie chaque question/VF à des "cards" existantes.
Génère dès maintenant l'objet JSON du cours interactif. Réponds uniquement par l'objet JSON :`,
  };
}

export function splitSource(source: string, chunkChars: number): string[] {
  if (!source) return [];
  if (chunkChars < 1) throw new Error('La taille de passage doit être supérieure à zéro.');
  const chunks: string[] = [];
  let offset = 0;
  while (offset < source.length) {
    let end = Math.min(source.length, offset + chunkChars);
    if (end < source.length) {
      const minimumBreak = offset + Math.floor(chunkChars * 0.6);
      const paragraphBreak = source.lastIndexOf('\n\n', end);
      const lineBreak = source.lastIndexOf('\n', end);
      if (paragraphBreak >= minimumBreak) end = paragraphBreak + 2;
      else if (lineBreak >= minimumBreak) end = lineBreak + 1;
    }
    if (end <= offset) end = Math.min(source.length, offset + chunkChars);
    chunks.push(source.slice(offset, end));
    offset = end;
  }
  return chunks;
}

const normTopic = (s: string) => s.toLocaleLowerCase('fr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const cardWords = (s: string) => s.toLocaleLowerCase('fr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[a-z0-9]{3,}/g) ?? [];
const ASPECTS = ['diagnostic différentiel', 'facteurs de risque', 'épidémiologie', 'physiopathologie', 'surveillance', 'complications', 'prévention', 'pronostic', 'traitement', 'examens', 'bilan', 'clinique', 'définition', 'pièges', 'étiologies'] as const;
const GENERIC_TOPIC_WORDS = new Set(['ictere', 'neonatal', 'infection', 'enfant', 'nouveau', 'ne', 'cours', 'pediatrie']);
const cleanCardBullets = (value: string) => value.split(/\n• |\n|• /).map(x => x.trim()).filter(x => {
  if (!x || /^[A-E]\s*[.)-]/i.test(x)) return false;
  if (/^(revoir l'ensemble des notions|voir cours|points essentiels)\b/i.test(x)) return false;
  if (/^(vous recevez|vous accueillez|un nouveau-ne de|un enfant de|cas clinique)\b/i.test(x)) return false;
  return true;
});
function cardAspect(card: Lecture['cards'][number]): string {
  const text = normTopic(`${card.topic ?? ''} ${card.q}`);
  return ASPECTS.find(aspect => text.includes(normTopic(aspect))) ?? 'généralités';
}
function cardTopic(card: Lecture['cards'][number]): string {
  const raw = (card.topic ?? card.q.replace(/[?:].*$/, '')).split(/\s*[:—-]\s*/)[0];
  return normTopic(raw) || 'généralités';
}
/** Consolidate only cards that share a topic and an aspect. */
export function mergePediatricCards(cards: Lecture['cards']): Lecture['cards'] {
  const merged: Lecture['cards'] = [];
  for (const card of cards) {
    const bullets = cleanCardBullets(card.a);
    if (!bullets.length) continue;
    const topic = cardTopic(card), aspect = cardAspect(card);
    // Frequent terms are treated as stop words when considering a topic label.
    const counts = new Map<string, number>();
    cards.forEach(c => new Set(cardWords(`${c.topic ?? ''} ${c.q}`)).forEach(w => counts.set(w, (counts.get(w) ?? 0) + 1)));
    const common = new Set([...counts].filter(([, n]) => n >= Math.ceil(cards.length * .6)).map(([w]) => w));
    const meaningful = topic.split(' ').filter(w => !GENERIC_TOPIC_WORDS.has(w) && !common.has(w));
    const normalizedTopic = meaningful.length ? meaningful.join(' ') : topic;
    const key = `${normalizedTopic}|${aspect}`;
    let target = merged.find(item => (item as any).__mergeKey === key);
    if (!target) {
      const created = { ...card, topic: card.topic ?? topic, q: `${card.topic ?? topic} : ${aspect} ?`, a: '' } as any;
      created.__mergeKey = key;
      merged.push(created);
    }
    // Keep all facts: split groups at eight bullets, retaining topic/aspect.
    for (const bullet of bullets) {
      let bucket = merged.filter(item => (item as any).__mergeKey === key).at(-1)!;
      let existing = cleanCardBullets(bucket.a);
      if (existing.length >= 8) {
        bucket = { ...card, topic: card.topic ?? topic, q: `${card.topic ?? topic} : ${aspect} (suite) ?`, a: '' } as any;
        (bucket as any).__mergeKey = key;
        merged.push(bucket);
        existing = [];
      }
      if (!existing.includes(bullet)) bucket.a = [...existing, bullet].join('\n• ');
    }
  }
  return merged.map((card, i) => { const { __mergeKey, ...clean } = card as any; return { ...clean, id: `c${i + 1}` }; });
}

export function findUncoveredPropositions(source: string, cards: Lecture['cards']): string[] {
  const propositions = source.split('\n').filter((line) => /^[A-E]\.\s/.test(line)).map((line) => line.trim());
  const corpus = cardWords(cards.map((card) => `${card.q} ${card.a} ${card.topic ?? ''}`).join(' '));
  const words = new Set(corpus);
  return propositions.filter((proposition) => {
    const terms = cardWords(proposition).filter((term) => !['dans', 'avec', 'pour', 'chez', 'est', 'une', 'des', 'les', 'sur'].includes(term));
    return terms.length > 0 && terms.filter((term) => !words.has(term)).length / terms.length > 0.6;
  });
}

/** Drop exact repeats only: merging by topic collapsed whole lectures into a few cards. */
function dedupeCards(cards: Lecture['cards']): Lecture['cards'] {
  const seen = new Set<string>();
  return cards.filter((card) => {
    const key = cardWords(`${card.q} ${card.a}`).join(' ');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map((card, i) => ({ ...card, id: `c${i + 1}` }));
}

/** Lecture excerpts that share the most words with a passage of QCMs. */
function relevantExcerpts(course: string, qcms: string, maxChars: number): string {
  const wanted = new Set(cardWords(qcms).filter((w) => w.length > 4));
  const picked = splitSource(course, 500)
    .map((text, order) => ({ text, order, score: new Set(cardWords(text).filter((w) => wanted.has(w))).size }))
    .sort((a, b) => b.score - a.score);
  const kept: typeof picked = [];
  let size = 0;
  for (const excerpt of picked) {
    if (size + excerpt.text.length > maxChars) continue;
    kept.push(excerpt);
    size += excerpt.text.length;
  }
  return kept.sort((a, b) => a.order - b.order).map((e) => e.text.trim()).join('\n');
}

/** One request per QCM passage, each with the matching parts of the PDF, so a long PDF adds no waiting. */
export function buildPediatricPassages(source: string, overheadTokens: number): string[] {
  const course = source.match(/<cours_professeur>\n([\s\S]*?)\n<\/cours_professeur>/)?.[1]?.trim() ?? '';
  const qcms = source.replace(/<cours_professeur>\n[\s\S]*?\n<\/cours_professeur>/, '').trim();
  // 500 safety margin + 300 for the topic list.
  const room = PEDIATRIC_TOTAL_TOKENS - PEDIATRIC_RESPONSE_TOKENS - overheadTokens - 800;
  const chars = Math.floor(room * 2.5);
  if (!qcms) return splitSource(course, chars);
  const excerptChars = course ? Math.floor(chars * 0.35) : 0;
  const parts = packPediatricQcmSource(qcms, 0, 0, Math.floor((chars - excerptChars) / 2.5));
  if (!course) return parts;
  return parts.map((part) => `${part}\n\n<extraits_cours>\n${relevantExcerpts(course, part, excerptChars)}\n</extraits_cours>`);
}

function mergeLectures(parts: Lecture[], input: GenerateLectureInput): Lecture {
  const cards: Lecture['cards'] = [];
  const quiz: Lecture['quiz'] = [];
  const vf: Lecture['vf'] = [];
  const keys: string[] = [];
  const contrasts: string[] = [];

  for (const part of parts) {
    const idMap = new Map<string, string>();
    for (const card of part.cards) {
      const id = `c${cards.length + 1}`;
      idMap.set(card.id, id);
      cards.push({ ...card, id });
    }
    const remap = (ids: string[]) => {
      const linked = ids.map((id) => idMap.get(id)).filter((id): id is string => Boolean(id));
      if (linked.length) return linked;
      return cards[0] ? [cards[0].id] : [];
    };
    for (const item of part.quiz) {
      quiz.push({
        ...item,
        id: `q${quiz.length + 1}`,
        cards: remap(item.cards),
        opts: item.opts.map((opt) => {
          const linked = opt.c?.map((id) => idMap.get(id)).filter((id): id is string => Boolean(id));
          return linked && linked.length ? { ...opt, c: linked } : { t: opt.t, ok: opt.ok };
        }),
      });
    }
    for (const item of part.vf) {
      vf.push({ ...item, id: `vf${vf.length + 1}`, cards: remap(item.cards) });
    }
    keys.push(...part.keys);
    contrasts.push(...part.contrasts);
  }

  return LectureSchema.parse({
    schema: 1 as const,
    id: input.id,
    name: input.name,
    ...(input.otrNumber ? { otrNumber: input.otrNumber } : {}),
    keys: [...new Set(keys)],
    contrasts: [...new Set(contrasts)],
    cards,
    quiz,
    vf,
  });
}

const GROQ_REQUEST_INTERVAL_MS = 61_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

class GroqChunkingRequiredError extends Error {
  constructor() {
    super('Le passage dépasse la capacité de traitement Groq.');
    this.name = 'GroqChunkingRequiredError';
  }
}

async function requestGroqLecture(
  input: GenerateLectureInput,
  apiKey: string,
  model: string,
  before: string,
  after: string,
  source: string,
  onProgress?: (message: string) => void,
  topics: string[] = [],
  audit = false,
): Promise<{ lecture: Lecture; warnings: string[] }> {
  // Groq's JSON mode can reject an otherwise usable generation after its own
  // output validator fails. Retry once in plain chat mode; the response still
  // goes through extractJsonFromAiResponse and the lecture schema below.
  let retryWithoutJsonMode = false;
  while (true) {
    const topicDirective = topics.length ? `Topics déjà créés (réutilise-les si pertinent): ${topics.join(' ; ')}\n` : '';
    const auditDirective = audit ? 'AUDIT DE COUVERTURE: crée uniquement les cartes qui couvrent les propositions fournies et ne sont pas déjà couvertes. N’inclus aucun fait nouveau.\n' : '';
    const requestBefore = `${before}${topicDirective}${auditDirective}`;
    const fit = fitGroqRequest({
      system: GROQ_SYSTEM_PROMPT,
      before: requestBefore,
      after,
      source,
    });
    if (fit.truncated) {
      throw new Error('Un passage dépasserait le quota Groq et risquerait d’être omis. La génération est arrêtée pour éviter un cours incomplet.');
    }
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: GROQ_SYSTEM_PROMPT },
          { role: 'user', content: `${requestBefore}${fit.source}${after}` },
        ],
        ...(!retryWithoutJsonMode ? { response_format: { type: 'json_object' } } : {}),
        temperature: 0.2,
        max_tokens: fit.maxTokens,
        // Hidden reasoning counts against max_tokens and left room for only a few cards.
        ...(model.startsWith('openai/gpt-oss') ? { reasoning_effort: 'low' } : {}),
      }),
    });

    if (response.ok) {
      const data = await response.json();
      const rawContent = data.choices?.[0]?.message?.content;
      if (data.choices?.[0]?.finish_reason === 'length') {
        throw new GroqChunkingRequiredError();
      }
      if (!rawContent) throw new Error('Groq a renvoyé une réponse vide.');
      const parsedJson = extractJsonFromAiResponse(rawContent);
      return {
        lecture: sanitizeLecturePayload(parsedJson, input),
        warnings: [],
      };
    }

    const errorBody = await response.text();
    let message = `Erreur Groq (${response.status})`;
    try {
      const parsed = JSON.parse(errorBody);
      if (parsed.error?.message) message = parsed.error.message;
    } catch {
      message = errorBody.slice(0, 300);
    }

    const tooLarge = response.status === 413 || /request too large/i.test(message);
    if (tooLarge) throw new GroqChunkingRequiredError();
    if (!retryWithoutJsonMode && /failed to (?:validate|generate) json/i.test(message)) {
      retryWithoutJsonMode = true;
      onProgress?.('Groq a rejeté le format JSON structuré. Nouvelle tentative avec validation JSON locale…');
      continue;
    }
    if (response.status === 429) {
      // Groq writes waits like "12.5s", "7m12.5s" or "1h2m3s".
      const wait = message.match(/try again in (?:(\d+)h)?(?:(\d+)m(?!s))?(?:([0-9.]+)s)?/i);
      const seconds = Number(wait?.[1] ?? 0) * 3600 + Number(wait?.[2] ?? 0) * 60 + Number(wait?.[3] ?? 0);
      const waitMs = Math.max(GROQ_REQUEST_INTERVAL_MS, seconds ? Math.ceil(seconds * 1000) + 750 : 0);
      if (waitMs > GROQ_MAX_WAIT_MS || /tokens per day|requests per day/i.test(message)) {
        throw new Error(`Quota journalier Groq atteint. Réessayez plus tard${seconds ? ` (dans environ ${Math.ceil(seconds / 60)} min)` : ''} : les passages déjà générés sont conservés.`);
      }
      onProgress?.(`Limite Groq atteinte : nouvelle tentative dans ${Math.ceil(waitMs / 1000)} s… La génération reprendra automatiquement.`);
      await sleep(waitMs);
      continue;
    }
    throw new Error(`Groq API : ${message}`);
  }
}

/**
 * Generates an interactive lecture using the Groq API.
 */
export async function generateLectureWithGroq(
  input: GenerateLectureInput,
  options: GenerateLectureOptions
): Promise<GenerateLectureResult> {
  const apiKey = options.apiKey?.trim();
  if (!apiKey) {
    throw new Error('Clé API Groq manquante. Obtenez une clé gratuite sans carte bancaire sur https://console.groq.com/keys');
  }

  const model = options.model || 'openai/gpt-oss-120b';
  const { before, after } = groqPromptParts(input, options.isMcqFocused);
  const probe = fitGroqRequest({
    system: GROQ_SYSTEM_PROMPT,
    before,
    after,
    source: input.text,
  });
  const overheadTokens = probe.estimatedInputTokens - estimateTokens(probe.source);
  const split = input.usePediatrieQcmBank
    ? buildPediatricPassages(input.text, overheadTokens)
    : splitSource(input.text, probe.source.length);
  const warnings: string[] = [];
  if (split.length > 1) {
    warnings.push('Les sources ont été découpées en passages pour respecter le quota gratuit Groq (8 000 jetons par minute).');
  }
  const storageKey = `lecture-progress:v2:${input.id}`;
  let saved: { parts: string[]; index: number; lectures: Lecture[] } | undefined;
  try { saved = typeof localStorage !== 'undefined' ? JSON.parse(localStorage.getItem(storageKey) || 'null') : undefined; } catch { saved = undefined; }
  const lectures: Lecture[] = saved?.parts.join('') === split.join('') ? saved.lectures : [];
  let index = saved?.parts.join('') === split.join('') ? saved.index : 0;
  const resumedFromSavedParts = index > 0 && lectures.length > 0;
  const topics = () => [...new Set(lectures.flatMap((l) => l.cards.map((c) => c.topic).filter((x): x is string => Boolean(x))))];
  let requestCount = 0;
  while (index < split.length) {
    if (requestCount > 0) {
      options.onProgress?.(
        `Quota Groq : pause de ${Math.ceil(GROQ_REQUEST_INTERVAL_MS / 1000)} s avant le passage ${index + 1}/${split.length}…`,
      );
      await sleep(GROQ_REQUEST_INTERVAL_MS);
    }
    options.onProgress?.(
      split.length > 1
        ? `Génération Groq, passage ${index + 1}/${split.length}…`
        : 'Génération Groq en cours…',
    );
    requestCount += 1;
    try {
      const result = await requestGroqLecture(input, apiKey, model, before, input.usePediatrieQcmBank
        ? after.replace('les cartes demandés', `les cartes demandés (vise ${Math.ceil(PEDIATRIC_TARGET_CARDS / split.length)} cartes distinctes pour ce passage, davantage si nécessaire)`)
        : after, split[index], options.onProgress, topics());
      lectures.push(result.lecture);
      warnings.push(...result.warnings);
      index += 1;
      try { if (typeof localStorage !== 'undefined') localStorage.setItem(storageKey, JSON.stringify({ parts: split, index, lectures })); } catch { /* storage may be unavailable */ }
    } catch (error) {
      if (!(error instanceof GroqChunkingRequiredError)) throw error;

      const source = split[index];
      if (source.length < 2) {
        throw new Error('Groq coupe encore la réponse pour un passage minimal. Réessayez avec un autre modèle ou une source plus concise.');
      }
      const smallerPassages = splitSource(source, Math.ceil(source.length / 2));
      split.splice(index, 1, ...smallerPassages);
      warnings.push('Un passage trop dense a été subdivisé pour éviter de perdre des notions dans une réponse tronquée.');
    }
  }

  try { if (typeof localStorage !== 'undefined') localStorage.removeItem(storageKey); } catch { /* storage may be unavailable */ }
  const combined = lectures.length === 1 ? lectures[0] : mergeLectures(lectures, input);
  if (input.usePediatrieQcmBank) {
    combined.cards = dedupeCards(combined.cards);
    const uncovered = findUncoveredPropositions(input.text, combined.cards).length;
    if (uncovered) warnings.push(`${uncovered} propositions de QCM semblent peu couvertes par les cartes (estimation par mots-clés) : vérifiez avec la banque QCM.`);
  }
  return {
    lecture: combined,
    warnings,
    resumedFromSavedParts,
  };
}

/**
 * Generates an interactive lecture using OpenRouter API.
 */
export async function generateLectureWithOpenRouter(
  input: GenerateLectureInput,
  options: GenerateLectureOptions
): Promise<GenerateLectureResult> {
  const apiKey = options.apiKey?.trim();
  if (!apiKey) {
    throw new Error('Clé API OpenRouter manquante. Obtenez une clé sur https://openrouter.ai/keys');
  }

  const model = options.model || 'google/gemini-2.0-flash-exp:free';
  const prompt = buildPrompt(input, options.isMcqFocused, options.examContext);

  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      'HTTP-Referer': 'https://residanat-smart-learning.app',
      'X-Title': 'Residanat App',
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: 'system',
          content: 'Tu es un assistant expert en pédagogie médicale. Tu réponds obligatoirement par un JSON valide.',
        },
        { role: 'user', content: prompt },
      ],
      response_format: { type: 'json_object' },
      temperature: 0.2,
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    let message = `Erreur OpenRouter (${response.status})`;
    try {
      const parsed = JSON.parse(errorBody);
      if (parsed.error?.message) message = parsed.error.message;
    } catch {
      message = errorBody.slice(0, 300);
    }
    throw new Error(`OpenRouter : ${message}`);
  }

  const data = await response.json();
  const rawContent = data.choices?.[0]?.message?.content;
  if (!rawContent) throw new Error('OpenRouter a renvoyé une réponse vide.');

  const parsedJson = extractJsonFromAiResponse(rawContent);
  const lecture = sanitizeLecturePayload(parsedJson, input);
  return { lecture, warnings: [] };
}

/**
 * Generates an interactive lecture from text using OpenAI Chat Completions.
 */
export async function generateLectureWithOpenAi(
  input: GenerateLectureInput,
  options: GenerateLectureOptions
): Promise<GenerateLectureResult> {
  const apiKey = options.apiKey?.trim();
  if (!apiKey) {
    throw new Error('Clé API OpenAI manquante. Veuillez saisir votre clé API OpenAI.');
  }

  const model = options.model || 'gpt-4o';
  const prompt = buildPrompt(input, options.isMcqFocused, options.examContext);

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: 'system',
          content: 'Tu es un assistant expert en pédagogie médicale. Tu réponds obligatoirement avec un JSON valide et structuré.',
        },
        { role: 'user', content: prompt },
      ],
      response_format: { type: 'json_object' },
      temperature: 0.2,
      max_tokens: 16000,
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    let message = `Erreur OpenAI (${response.status})`;
    try {
      const parsed = JSON.parse(errorBody);
      if (parsed.error?.message) {
        message = parsed.error.message;
      }
    } catch {
      message = errorBody.slice(0, 300);
    }
    throw new Error(`OpenAI API : ${message}`);
  }

  const data = await response.json();
  const rawContent = data.choices?.[0]?.message?.content;
  if (!rawContent) {
    throw new Error('OpenAI a renvoyé une réponse vide.');
  }

  const parsedJson = extractJsonFromAiResponse(rawContent);
  const lecture = sanitizeLecturePayload(parsedJson, input);
  return { lecture, warnings: [] };
}

/**
 * Unified generation entrypoint supporting Gemini, Groq, OpenRouter, and OpenAI.
 */
export async function generateLecture(
  input: GenerateLectureInput,
  options: GenerateLectureOptions
): Promise<GenerateLectureResult> {
  const provider = options.provider || 'gemini';
  let sourceInput = input;
  let qcmQuestionsIncluded: number | undefined;
  const qcmWarnings: string[] = [];
  let qcmText = options.examContext ?? '';
  let fullQcmText = qcmText;

  if (input.usePediatrieQcmBank && !options.examContext) {
    try {
      const qcm = await loadPediatrieQcmContext(input.qcmTopic, input.name);
      qcmText = qcm.text;
      fullQcmText = qcm.text;
      qcmQuestionsIncluded = qcm.count;
      if (!qcm.count) qcmWarnings.push('Aucun QCM réel correspondant à ce cours n’a été trouvé ; les points clés et cartes seront générés à partir du document fourni.');
    } catch (reason) {
      qcmWarnings.push(`La banque QCM pédiatrique n’a pas pu être chargée : ${reason instanceof Error ? reason.message : String(reason)}.`);
    }
  } else if (!options.examContext) {
    try {
      const qcm = await fetchQcmExamContext({ ...input, topic: input.qcmTopic });
      qcmText = qcm.text;
      fullQcmText = qcm.fullText;
      qcmQuestionsIncluded = qcm.configured ? qcm.count : undefined;
      if (provider === 'groq') {
        if (!qcm.configured) qcmWarnings.push('Supabase n’est pas configuré : génération à partir du document du professeur uniquement.');
        else if (!qcm.count) qcmWarnings.push('Aucun QCM corrigé correspondant n’a été trouvé ; vérifiez la couverture de la banque avant publication.');
      }
    } catch (reason) {
      if (provider === 'groq') {
        qcmWarnings.push(`La banque QCM n’a pas pu être chargée : ${reason instanceof Error ? reason.message : String(reason)}.`);
      }
    }
  }

  if (input.usePediatrieQcmBank && !input.text.trim() && !fullQcmText.trim()) {
    const detail = qcmWarnings.length ? ` ${qcmWarnings.join(' ')}` : '';
    throw new Error(`Impossible de générer le cours : aucun QCM pédiatrique correspondant n’est disponible dans la banque intégrée.${detail}`);
  }

  if (provider === 'groq') {
    sourceInput = {
      ...input,
      text: [
        `<cours_professeur>\n${input.text}\n</cours_professeur>`,
        ...(fullQcmText ? [fullQcmText] : []),
      ].join('\n\n'),
    };
  }
  const enriched = qcmText ? { ...options, examContext: qcmText } : options;

  let result: GenerateLectureResult;
  if (provider === 'gemini') {
    result = await generateLectureWithGemini(input, enriched);
  } else if (provider === 'groq') {
    result = await generateLectureWithGroq(sourceInput, { ...options, examContext: undefined });
  } else if (provider === 'openrouter') {
    result = await generateLectureWithOpenRouter(input, enriched);
  } else {
    result = await generateLectureWithOpenAi(input, enriched);
  }
  return {
    ...result,
    warnings: [...qcmWarnings, ...result.warnings],
    ...(qcmQuestionsIncluded !== undefined ? { qcmQuestionsIncluded } : {}),
  };
}
