import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const repoRoot = resolve(import.meta.dirname, '..');
const bankPath = resolve(repoRoot, 'public/data/pediatrie-qcm.json');
const args = process.argv.slice(2);

function optionValue(name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

const lectureFilter = optionValue('--lecture');
const outPath = optionValue('--out');
const postUrl = optionValue('--post') ?? process.env.N8N_QCM_WEBHOOK_URL;

const database = JSON.parse(await readFile(bankPath, 'utf8'));
const questions = [];

for (const module of database.modules ?? []) {
  for (const lecture of module.lectures ?? []) {
    if (lectureFilter && lecture.title !== lectureFilter) continue;
    for (const section of lecture.sections ?? []) {
      for (const question of section.questions ?? []) {
        const options = Object.entries(question.options ?? {}).map(([letter, text]) => ({
          l: letter,
          t: String(text),
          c: question.correctAnswers.includes(letter),
        }));
        questions.push({
          id: question.id,
          module: module.title,
          lecture: lecture.title,
          section: section.title,
          subject: question.subject,
          stem: question.question,
          context: question.context,
          options,
          answer: question.correctAnswers,
          correctAnswers: question.correctAnswers,
          answerStatus: question.answerStatus,
          answerVerified: question.answerVerified,
          explanation: question.explanation,
          sources: question.sources?.map((source) => source.label) ?? [],
          faculty: section.sourceLabel,
        });
      }
    }
  }
}

if (!questions.length) {
  throw new Error(lectureFilter
    ? `Aucun QCM trouvé pour le cours « ${lectureFilter} ».`
    : 'La banque de pédiatrie ne contient aucun QCM.');
}

const payload = { questions };
const json = JSON.stringify(payload, null, 2);
if (outPath) await writeFile(resolve(outPath), `${json}\n`, 'utf8');

let responseSummary = '';
if (postUrl) {
  const url = new URL(postUrl);
  if (lectureFilter) url.searchParams.set('lecture', lectureFilter);
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: json,
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`Webhook HTTP ${response.status}: ${text.slice(0, 1000)}`);
  responseSummary = ` POST ${url.toString()} -> HTTP ${response.status} ${text.slice(0, 500)}`;
}

console.log(`Exporté ${questions.length} QCM de pédiatrie${lectureFilter ? ` pour « ${lectureFilter} »` : ''}.${outPath ? ` Fichier: ${resolve(outPath)}` : ''}${responseSummary}`);
