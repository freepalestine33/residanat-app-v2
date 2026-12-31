import { describe, expect, it } from 'vitest';
import db from '../../public/data/pediatrie-qcm.json';
import { formatPediatrieQcmSource } from '../data/pediatrieQcm';
import { estimateTokens, groqPromptParts, MEDICAL_AI_PROMPT_TEMPLATE, PEDIATRIE_QCM_BANK_INSTRUCTION } from './aiLectureGenerator';
import { estimateGenerationTokens, packPediatricQcmSource, PEDIATRIC_RESPONSE_RESERVE, PEDIATRIC_REQUEST_BUDGET } from './pediatricGeneration';

const getLecture = (title: string) => (db.modules as any[]).flatMap((m) => m.lectures).find((l) => l.title === title);
const system = 'Tu es un expert en pédagogie médicale et en QCM de résidanat. Priorité aux pièges et aux notions qui tombent en examen. Tu réponds obligatoirement par un JSON valide.';
const inputOverhead = (name: string, topic: string, source: string) => {
  const parts = groqPromptParts({ id: 'measure', name, qcmTopic: topic, text: source, usePediatrieQcmBank: true });
  return estimateTokens(`${system}\n${parts.before}\n${parts.after}`);
};

describe('pure pediatric source packing', () => {
  it.each(['Infection néonatale', 'ARC : Examen du nouveau né'])('packs %s deterministically under budget', (title) => {
    const lecture = getLecture(title);
    const source = formatPediatrieQcmSource(lecture).text;
    const overhead = inputOverhead(title, 'Néonatalogie', source);
    const first = packPediatricQcmSource(source, overhead);
    const second = packPediatricQcmSource(source, overhead);
    expect(second).toEqual(first);
    expect(first.every((part) => estimateGenerationTokens(part) + overhead + PEDIATRIC_RESPONSE_RESERVE <= PEDIATRIC_REQUEST_BUDGET)).toBe(true);
    console.log(`${title}: ${source.length} chars, ${estimateTokens(source)} estimated source tokens, ${first.length} parts`);
    if (title === 'Infection néonatale') expect(first.length).toBeLessThanOrEqual(5);
  });

  it('keeps every part within the production input and response budget for both sources', () => {
    for (const title of ['Infection néonatale', 'ARC : Examen du nouveau né']) {
      const lecture = getLecture(title);
      const source = formatPediatrieQcmSource(lecture).text;
      const overhead = inputOverhead(title, 'Néonatalogie', source);
      const parts = packPediatricQcmSource(source, overhead, PEDIATRIC_RESPONSE_RESERVE, PEDIATRIC_REQUEST_BUDGET);
      expect(parts.every((part) => estimateGenerationTokens(part) + overhead + PEDIATRIC_RESPONSE_RESERVE <= PEDIATRIC_REQUEST_BUDGET)).toBe(true);
      expect(packPediatricQcmSource(source, overhead, PEDIATRIC_RESPONSE_RESERVE, PEDIATRIC_REQUEST_BUDGET)).toEqual(parts);
    }
  });

  it('reproduces the legacy calculation from the historical request budgets', () => {
    const lecture = getLecture('Infection néonatale');
    const items = lecture.sections.flatMap((section: any) => section.questions.map((question: any) => [
      `QCM ${question.id}${question.subject ? ` · ${question.subject}` : ''}`,
      `Énoncé : ${question.question}`,
      question.context ? `Contexte : ${question.context}` : '',
      `Propositions : ${Object.entries(question.options).map(([letter, value]) => `${letter}. ${value}`).join(' | ') || 'non transcrites'}`,
      `Réponses enregistrées : ${question.correctAnswers.join(', ') || 'non disponibles'}${question.answerStatus ? ` (${question.answerStatus})` : ''}`,
      question.explanation ? `Explication de la source : ${question.explanation}` : '',
      `Sources : ${question.sources.map((s: any) => s.label).join(', ') || section.sourceLabel || 'non précisées'}`,
    ].filter(Boolean).join('\n')));
    const legacyBank = ['<banque_qcm_pediatrie>', `Questions réelles de la banque pour « ${lecture.title} » (${items.length}). Utilise-les uniquement pour hiérarchiser les points clés et cartes. N’en crée pas de nouvelles et ne produis aucun vrai/faux.`, ...items, '</banque_qcm_pediatrie>'].join('\n\n');
    const legacy = `<cours_professeur>\n\n</cours_professeur>\n\n${legacyBank}`;
    const oldPrompt = `${MEDICAL_AI_PROMPT_TEMPLATE}\n\n${PEDIATRIE_QCM_BANK_INSTRUCTION}`;
    const overhead = estimateTokens(`${system}\n${oldPrompt}\nTitre du cours attendu : Infection néonatale\nIdentifiant : infection_neonatale\n`);
    const oldMaxTokens = 3200;
    let oldSourceTokens = 8000 - 500 - oldMaxTokens - overhead;
    let completion = oldMaxTokens;
    if (oldSourceTokens < 250) { completion = Math.max(900, 8000 - 500 - overhead - 250); oldSourceTokens = 8000 - 500 - completion - overhead; }
    const oldCharsPerPart = Math.floor(oldSourceTokens * 2.5);
    const oldPartCount = Math.ceil(legacy.length / oldCharsPerPart);
    expect(oldMaxTokens).toBe(3200);
    expect(oldPartCount).toBe(7);
    console.log(`legacy from git budget values: ${legacy.length} chars; overhead ${overhead}; response reserve ${completion}; source budget ${oldSourceTokens} tokens; parts ${oldPartCount}`);
  });
});
