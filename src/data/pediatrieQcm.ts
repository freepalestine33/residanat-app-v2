import { z } from 'zod';

const ResourceSchema = z.object({
  id: z.string(),
  title: z.string(),
  type: z.string().optional(),
  authors: z.string().optional(),
  publisher: z.string().optional(),
  date: z.string().optional(),
  file: z.string().optional(),
  note: z.string().optional(),
});

const SourceSchema = z.object({ id: z.string(), label: z.string() });

const QuestionSchema = z.object({
  id: z.string(),
  subject: z.string(),
  question: z.string(),
  context: z.string(),
  options: z.record(z.string(), z.string()),
  correctAnswers: z.array(z.string()),
  answerStatus: z.string(),
  answerVerified: z.boolean(),
  explanation: z.string(),
  sources: z.array(SourceSchema),
  resources: z.array(SourceSchema),
});

const SectionSchema = z.object({
  id: z.string(),
  title: z.string(),
  sourceId: z.string(),
  sourceLabel: z.string(),
  questions: z.array(QuestionSchema),
});

const LectureSchema = z.object({
  id: z.string(),
  title: z.string(),
  sections: z.array(SectionSchema),
});

const ModuleSchema = z.object({
  id: z.string(),
  title: z.string(),
  lectures: z.array(LectureSchema),
});

const DatabaseSchema = z.object({
  title: z.string(),
  version: z.string(),
  modules: z.array(ModuleSchema),
  resources: z.array(ResourceSchema),
});

export type PediatrieQcmDatabase = z.infer<typeof DatabaseSchema>;
export type PediatrieQcmQuestion = z.infer<typeof QuestionSchema>;
export type PediatrieQcmResource = z.infer<typeof ResourceSchema>;
export type PediatrieQcmItem = {
  module: PediatrieQcmDatabase['modules'][number];
  lecture: PediatrieQcmDatabase['modules'][number]['lectures'][number];
  section: PediatrieQcmDatabase['modules'][number]['lectures'][number]['sections'][number];
  question: PediatrieQcmQuestion;
};

export function getPediatrieQcmHref(module?: string | null, lecture?: string | null): string {
  const params = new URLSearchParams();
  if (module) params.set('module', module);
  if (lecture) params.set('lecture', lecture);
  const query = params.toString();
  return query ? `/pediatrie-qcm?${query}` : '/pediatrie-qcm';
}

export async function loadPediatrieQcmContext(moduleTitle: string | undefined, lectureTitle: string): Promise<{ text: string; count: number }> {
  const database = await loadPediatrieQcmDatabase();
  const normalize = (value: string) => value.trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’']/g, '')
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('fr');
  const matchingModules = database.modules.filter((module) => !moduleTitle || normalize(module.title) === normalize(moduleTitle));
  const lecture = matchingModules
    .flatMap((module) => module.lectures)
    .find((item) => normalize(item.title) === normalize(lectureTitle));
  if (!lecture) return { text: '', count: 0 };

  const items = lecture.sections.flatMap((section) => section.questions.map((question) => [
    `QCM ${question.id}${question.subject ? ` · ${question.subject}` : ''}`,
    `Énoncé : ${question.question}`,
    question.context ? `Contexte : ${question.context}` : '',
    `Propositions : ${Object.entries(question.options).map(([letter, text]) => `${letter}. ${text}`).join(' | ') || 'non transcrites'}`,
    `Réponses enregistrées : ${question.correctAnswers.join(', ') || 'non disponibles'}${question.answerStatus ? ` (${question.answerStatus})` : ''}`,
    question.explanation ? `Explication de la source : ${question.explanation}` : '',
    `Sources : ${question.sources.map((source) => source.label).join(', ') || section.sourceLabel || 'non précisées'}`,
  ].filter(Boolean).join('\n')));

  return {
    text: [
      '<banque_qcm_pediatrie>',
      `Questions réelles de la banque pour « ${lecture.title} » (${items.length}). Utilise-les uniquement pour hiérarchiser les points clés et cartes. N’en crée pas de nouvelles et ne produis aucun vrai/faux.`,
      ...items,
      '</banque_qcm_pediatrie>',
    ].join('\n\n'),
    count: items.length,
  };
}

export async function loadPediatrieQcmDatabase(): Promise<PediatrieQcmDatabase> {
  const response = await fetch(`${import.meta.env.BASE_URL}data/pediatrie-qcm.json`);
  if (!response.ok) throw new Error(`La banque QCM de pédiatrie est indisponible (${response.status}).`);
  return DatabaseSchema.parse(await response.json());
}

export function flattenPediatrieQcm(database: PediatrieQcmDatabase): PediatrieQcmItem[] {
  return database.modules.flatMap((module) => module.lectures.flatMap((lecture) =>
    lecture.sections.flatMap((section) => section.questions.map((question) => ({
      module,
      lecture,
      section,
      question,
    }))),
  ));
}
