import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Search } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { Header } from '../components/layout/Header';
import { TabBar } from '../components/layout/TabBar';
import { coreTabs } from '../components/layout/tabs';
import '../styles/pediatrie-qcm.css';
import {
  flattenPediatrieQcm,
  loadPediatrieQcmDatabase,
  type PediatrieQcmDatabase,
  type PediatrieQcmItem,
  type PediatrieQcmResource,
} from '../data/pediatrieQcm';
import {
  isPediatrieQcmAnswerCorrect,
  normalizeQcmSearch,
  readPediatrieQcmProgress,
  summarizePediatrieQcmProgress,
  type PediatrieQcmProgress,
} from '../lib/pediatrieQcm';

const PROGRESS_KEY = 'easymed:pediatrie-qcm-progress:v1';
const PAGE_SIZE = 20;

function getCorrectionLabel(question: PediatrieQcmItem['question']): string {
  if (!question.correctAnswers.length) return 'Sans corrigé';
  if (question.correctAnswers.some((answer) => !(answer in question.options))) return 'Corrigé incomplet';
  if (question.answerStatus === 'proposé') return 'Correction proposée';
  if (!question.answerVerified || question.answerStatus === 'à vérifier') return 'À vérifier';
  return 'Corrigé';
}

function getResourceLabel(resource: PediatrieQcmResource | undefined, fallback: string): string {
  return resource?.title ?? fallback;
}

export function PediatrieQcmPage() {
  const [searchParams] = useSearchParams();
  const [database, setDatabase] = useState<PediatrieQcmDatabase | null>(null);
  const [loadError, setLoadError] = useState('');
  const [progress, setProgress] = useState<PediatrieQcmProgress>({});
  const [storageError, setStorageError] = useState('');
  const [moduleId, setModuleId] = useState('');
  const [lectureId, setLectureId] = useState('');
  const [resourceFilters, setResourceFilters] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [unansweredOnly, setUnansweredOnly] = useState(false);
  const [incorrectOnly, setIncorrectOnly] = useState(false);
  const [selections, setSelections] = useState<Record<string, string[]>>({});
  const [page, setPage] = useState(1);

  useEffect(() => {
    let active = true;
    loadPediatrieQcmDatabase()
      .then((loaded) => { if (active) setDatabase(loaded); })
      .catch((reason: unknown) => {
        if (active) setLoadError(reason instanceof Error ? reason.message : String(reason));
      });
    try {
      setProgress(readPediatrieQcmProgress(window.localStorage.getItem(PROGRESS_KEY)));
    } catch (reason) {
      setStorageError(reason instanceof Error ? reason.message : String(reason));
    }
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!database) return;
    const requestedModule = searchParams.get('module') ?? '';
    const requestedLecture = searchParams.get('lecture') ?? '';
    const selectedModule = database.modules.find((module) =>
      module.id === requestedModule || normalizeQcmSearch(module.title) === normalizeQcmSearch(requestedModule),
    );
    if (!selectedModule) return;
    setModuleId(selectedModule.id);
    const selectedLecture = selectedModule.lectures.find((lecture) =>
      lecture.id === requestedLecture || normalizeQcmSearch(lecture.title) === normalizeQcmSearch(requestedLecture),
    );
    if (selectedLecture) setLectureId(selectedLecture.id);
  }, [database, searchParams]);

  const items = useMemo(() => database ? flattenPediatrieQcm(database) : [], [database]);
  const selectedModule = database?.modules.find((module) => module.id === moduleId);
  const availableLectures = selectedModule?.lectures ?? [];
  const scopedItems = useMemo(() => items.filter((item) =>
    (!moduleId || item.module.id === moduleId) &&
    (!lectureId || item.lecture.id === lectureId),
  ), [items, moduleId, lectureId]);

  const resourceOptions = useMemo(() => {
    const options = new Map<string, string>();
    for (const item of scopedItems) {
      const sourceId = item.section.sourceId || item.section.sourceLabel;
      if (sourceId && item.section.sourceLabel) options.set(`source:${sourceId}`, item.section.sourceLabel);
      for (const source of item.question.sources) options.set(`source:${source.id}`, source.label);
      for (const resource of item.question.resources) {
        const catalogResource = database?.resources.find((candidate) => candidate.id === resource.id);
        options.set(`resource:${resource.id}`, getResourceLabel(catalogResource, resource.label));
      }
    }
    return [...options.entries()].sort((a, b) => a[1].localeCompare(b[1], 'fr'));
  }, [database, scopedItems]);

  const resourceItems = useMemo(() => {
    if (!resourceFilters.length) return scopedItems;
    return scopedItems.filter((item) => resourceFilters.some((filter) => {
      const [kind, ...parts] = filter.split(':');
      const id = parts.join(':');
      return kind === 'resource'
        ? item.question.resources.some((resource) => resource.id === id)
        : item.section.sourceId === id || item.section.sourceLabel === id || item.question.sources.some((source) => source.id === id);
    }));
  }, [resourceFilters, scopedItems]);

  const searchFilteredItems = useMemo(() => {
    const term = normalizeQcmSearch(query);
    if (!term) return resourceItems;
    return resourceItems.filter(({ module, lecture, section, question }) => normalizeQcmSearch([
      module.title,
      lecture.title,
      section.title,
      section.sourceLabel,
      question.subject,
      question.question,
      question.context,
      ...Object.values(question.options),
      ...question.sources.map((source) => source.label),
      ...question.resources.flatMap((resource) => [
        resource.label,
        database?.resources.find((candidate) => candidate.id === resource.id)?.title ?? '',
      ]),
    ].join(' ')).includes(term));
  }, [database, query, resourceItems]);

  const visibleItems = useMemo(() => searchFilteredItems.filter(({ question }) => {
    const answer = progress[question.id];
    if (unansweredOnly && answer) return false;
    if (incorrectOnly && (!answer || answer.correct)) return false;
    return true;
  }), [incorrectOnly, progress, searchFilteredItems, unansweredOnly]);

  const scopedProgress = useMemo(
    () => summarizePediatrieQcmProgress(resourceItems.map((item) => item.question), progress),
    [progress, resourceItems],
  );
  const pageCount = Math.max(1, Math.ceil(visibleItems.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageItems = visibleItems.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const progressPercent = scopedProgress.total ? Math.round((scopedProgress.answered / scopedProgress.total) * 100) : 0;
  const correctnessPercent = scopedProgress.answered
    ? Math.round((scopedProgress.correct / scopedProgress.answered) * 100)
    : null;

  const saveProgress = (updated: PediatrieQcmProgress) => {
    setProgress(updated);
    setStorageError('');
    try {
      window.localStorage.setItem(PROGRESS_KEY, JSON.stringify(updated));
    } catch (reason) {
      setStorageError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const verifyAnswer = (item: PediatrieQcmItem) => {
    const selected = selections[item.question.id] ?? [];
    if (!selected.length) return;
    const updated = {
      ...progress,
      [item.question.id]: {
        selected,
        correct: isPediatrieQcmAnswerCorrect(item.question, selected),
      },
    };
    saveProgress(updated);
  };

  const restartQuestion = (questionId: string) => {
    const updated = { ...progress };
    delete updated[questionId];
    saveProgress(updated);
    setSelections((current) => {
      const next = { ...current };
      delete next[questionId];
      return next;
    });
  };

  const changeModule = (value: string) => {
    setModuleId(value);
    setLectureId('');
    setResourceFilters([]);
    setPage(1);
  };

  const changeLecture = (value: string) => {
    setLectureId(value);
    setResourceFilters([]);
    setPage(1);
  };

  const selectedResources = resourceFilters.map((value) => resourceOptions.find(([option]) => option === value)?.[1]).filter((label): label is string => Boolean(label));

  return (
    <>
      <Header />
      <TabBar tabs={coreTabs} />
      <main className="wrap pediatrie-qcm-wrap">
        <nav className="lecture-topbar" aria-label="Retour à la liste des cours">
          <Link className="back-link" to="/lectures">
            <span className="back-link-icon"><ArrowLeft size={16} strokeWidth={2.4} aria-hidden="true" /></span>
            <span className="back-link-label">Tous les cours</span>
          </Link>
        </nav>

        <section className="panel pediatrie-qcm-intro">
          <p className="eyebrow">Banque officielle · Pédiatrie</p>
          <h1>QCM de pédiatrie</h1>
          <p className="muted">
            Les questions réelles sont classées par module, cours et source. Les réponses et explications restent celles des documents fournis.
          </p>
          {database && <p className="pediatrie-qcm-total">{items.length.toLocaleString('fr-FR')} QCM · {database.modules.length} modules · {database.resources.length} ressources</p>}
          {!database && !loadError && <p className="muted" role="status">Chargement de la banque QCM…</p>}
          {loadError && <p className="notice error" role="alert">Impossible de charger la banque QCM : {loadError}</p>}
          {storageError && <p className="notice error" role="alert">La progression locale ne peut pas être enregistrée ou restaurée : {storageError}</p>}
        </section>

        {database && (
          <>
            <section className="panel pediatrie-qcm-filter-panel" aria-label="Filtres de la banque QCM">
              <label className="pediatrie-qcm-search">
                <span className="sr-only">Rechercher dans les questions, propositions et ressources</span>
                <Search size={18} aria-hidden="true" />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => { setQuery(event.target.value); setPage(1); }}
                  placeholder="Rechercher une question, une proposition ou une ressource…"
                />
              </label>
              <div className="pediatrie-qcm-selectors">
                <label>
                  <span className="field-label">Module</span>
                  <select value={moduleId} onChange={(event) => changeModule(event.target.value)}>
                    <option value="">Tous les modules ({database.modules.length})</option>
                    {database.modules.map((module) => <option key={module.id} value={module.id}>{module.title}</option>)}
                  </select>
                </label>
                <label>
                  <span className="field-label">Cours / lecture</span>
                  <select value={lectureId} onChange={(event) => changeLecture(event.target.value)} disabled={!availableLectures.length}>
                    <option value="">Tous les cours{selectedModule ? ` (${selectedModule.lectures.length})` : ''}</option>
                    {availableLectures.map((lecture) => <option key={lecture.id} value={lecture.id}>{lecture.title}</option>)}
                  </select>
                </label>
                <div className="pediatrie-qcm-resource-filter">
                  <span className="field-label">Sources / ressources</span>
                  <details className="pediatrie-qcm-resource-picker">
                    <summary aria-label="Choisir une ou plusieurs sources ou ressources">
                      {resourceFilters.length ? `${resourceFilters.length} sélectionnée${resourceFilters.length === 1 ? '' : 's'}` : 'Toutes les sources et ressources'}
                    </summary>
                    <div className="pediatrie-qcm-resource-options">
                      {resourceOptions.map(([value, label]) => (
                        <label key={value}>
                          <input type="checkbox" checked={resourceFilters.includes(value)} onChange={(event) => {
                            setResourceFilters((current) => event.target.checked
                              ? [...current, value]
                              : current.filter((filter) => filter !== value));
                            setPage(1);
                          }} />
                          <span>{label}</span>
                          <small>{value.startsWith('source:') ? 'Source' : 'Ressource'}</small>
                        </label>
                      ))}
                      {!resourceOptions.length && <p className="muted">Aucune source ou ressource dans ce périmètre.</p>}
                    </div>
                  </details>
                  {resourceFilters.length > 0 && <button className="pediatrie-qcm-clear-resources" type="button" onClick={() => { setResourceFilters([]); setPage(1); }}>Effacer</button>}
                </div>
              </div>
              <div className="pediatrie-qcm-toggle-row">
                <label className="check-filter">
                  <input type="checkbox" checked={unansweredOnly} onChange={(event) => {
                    setUnansweredOnly(event.target.checked);
                    if (event.target.checked) setIncorrectOnly(false);
                    setPage(1);
                  }} />
                  Non répondues
                </label>
                <label className="check-filter">
                  <input type="checkbox" checked={incorrectOnly} onChange={(event) => {
                    setIncorrectOnly(event.target.checked);
                    if (event.target.checked) setUnansweredOnly(false);
                    setPage(1);
                  }} />
                  Réponses incorrectes
                </label>
                <span className="muted">{visibleItems.length.toLocaleString('fr-FR')} question{visibleItems.length === 1 ? '' : 's'} affichée{visibleItems.length === 1 ? '' : 's'}</span>
              </div>
            </section>

            <section className="panel pediatrie-qcm-progress" aria-label="Progression des réponses">
              <div className="pediatrie-qcm-progress-heading">
                <div>
                  <strong>{correctnessPercent === null ? '—' : `${correctnessPercent}%`}</strong>
                  <span>{selectedModule?.title ?? 'Progression globale'}{selectedResources.length ? ` · ${selectedResources.length} source${selectedResources.length === 1 ? '' : 's'} / ressource${selectedResources.length === 1 ? '' : 's'}` : ''}</span>
                </div>
                <span className="muted">{scopedProgress.answered} répondues / {scopedProgress.total} questions corrigées</span>
              </div>
              <div
                className="pediatrie-qcm-progress-track"
                role="progressbar"
                aria-label="Progression des QCM pédiatriques"
                aria-valuemin={0}
                aria-valuemax={scopedProgress.total}
                aria-valuenow={scopedProgress.answered}
              >
                <span className="pediatrie-qcm-progress-correct" style={{ width: `${scopedProgress.total ? (scopedProgress.correct / scopedProgress.total) * 100 : 0}%` }} />
                <span className="pediatrie-qcm-progress-incorrect" style={{ width: `${scopedProgress.total ? (scopedProgress.incorrect / scopedProgress.total) * 100 : 0}%` }} />
              </div>
              <div className="pediatrie-qcm-progress-legend">
                <span>{scopedProgress.correct} justes</span>
                <span>{scopedProgress.incorrect} incorrectes</span>
                <span>{progressPercent}% traitées</span>
                <span>Progression locale</span>
              </div>
            </section>

            {pageItems.length === 0 ? (
              <section className="panel pediatrie-qcm-empty" role="status">Aucune question ne correspond à ces filtres.</section>
            ) : (
              <section className="pediatrie-qcm-list" aria-label="Questions de pédiatrie">
                {pageItems.map(({ module, lecture, section, question }, index) => {
                  const saved = progress[question.id];
                  const selected = saved?.selected ?? selections[question.id] ?? [];
                  const canGrade = question.correctAnswers.length > 0 &&
                    question.correctAnswers.every((answer) => answer in question.options);
                  return (
                    <article className="card pediatrie-qcm-question" key={question.id}>
                      <div className="pediatrie-qcm-question-header">
                        <div>
                          <p className="eyebrow">{module.title} · {lecture.title}</p>
                          <p className="pediatrie-qcm-question-source">
                            {section.title || section.sourceLabel || 'Série de QCM'}
                            {section.sourceLabel && section.sourceLabel !== section.title ? ` · ${section.sourceLabel}` : ''}
                          </p>
                        </div>
                        <div className="pediatrie-qcm-question-badges">
                          <span className="pill">{(currentPage - 1) * PAGE_SIZE + index + 1} / {visibleItems.length}</span>
                          <span className={question.answerVerified && canGrade ? 'pediatrie-qcm-correction-badge' : 'pediatrie-qcm-correction-badge is-unverified'}>
                            {getCorrectionLabel(question)}
                          </span>
                        </div>
                      </div>
                      {question.subject && <p className="pediatrie-qcm-subject">{question.subject}</p>}
                      {question.context && <p className="pediatrie-qcm-context">{question.context}</p>}
                      <h2 className="pediatrie-qcm-prompt">{question.question}</h2>
                      <fieldset className="option-list pediatrie-qcm-options" disabled={saved !== undefined || !canGrade}>
                        <legend className="sr-only">Sélectionnez toutes les réponses correctes</legend>
                        {Object.entries(question.options).map(([letter, text]) => {
                          const isSelected = selected.includes(letter);
                          const isCorrect = question.correctAnswers.includes(letter);
                          const optionClass = saved && isCorrect
                            ? 'option-correct'
                            : saved && isSelected && !isCorrect
                              ? 'option-incorrect'
                              : '';
                          return (
                            <label className={`option-row ${optionClass}`} key={letter}>
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => setSelections((current) => {
                                  const currentSelected = current[question.id] ?? [];
                                  const next = currentSelected.includes(letter)
                                    ? currentSelected.filter((value) => value !== letter)
                                    : [...currentSelected, letter];
                                  return { ...current, [question.id]: next };
                                })}
                              />
                              <span className="pediatrie-qcm-option-letter">{letter}.</span>
                              <span>{text}</span>
                              {saved && isCorrect && <strong className="correct-mark" aria-label="Bonne réponse">✓</strong>}
                              {saved && isSelected && !isCorrect && <strong className="incorrect-mark" aria-label="Réponse incorrecte">×</strong>}
                            </label>
                          );
                        })}
                      </fieldset>
                      {!canGrade && <p className="notice">Aucun corrigé exploitable n’est disponible pour cette question ; aucune réponse n’a été ajoutée.</p>}
                      {saved ? (
                        <>
                          <p className={saved.correct ? 'notice success' : 'notice error'} role="status">
                            {saved.correct ? 'Bonne réponse.' : 'Réponse incorrecte.'}
                            {question.explanation ? ` ${question.explanation}` : ''}
                          </p>
                          <button className="btn ghost btn-sm" type="button" onClick={() => restartQuestion(question.id)}>Recommencer</button>
                        </>
                      ) : canGrade && (
                        <button
                          className="btn"
                          type="button"
                          disabled={!selected.length}
                          onClick={() => verifyAnswer({ module, lecture, section, question })}
                        >
                          Vérifier
                        </button>
                      )}
                      {(question.sources.length > 0 || question.resources.length > 0) && (
                        <div className="pediatrie-qcm-references" aria-label="Sources et ressources">
                          {question.sources.map((source) => <span className="pediatrie-qcm-reference" key={`source-${source.id}`}>{source.label}</span>)}
                          {question.resources.map((resource) => {
                            const catalogResource = database.resources.find((candidate) => candidate.id === resource.id);
                            return (
                              <span className="pediatrie-qcm-reference" key={`resource-${resource.id}`} title={catalogResource?.note}>
                                {getResourceLabel(catalogResource, resource.label)}
                                {catalogResource?.authors ? ` · ${catalogResource.authors}` : ''}
                                {catalogResource?.date ? ` · ${catalogResource.date}` : ''}
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </article>
                  );
                })}
              </section>
            )}

            {pageCount > 1 && (
              <nav className="pediatrie-qcm-pagination" aria-label="Pages de questions">
                <button className="btn ghost" type="button" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Précédent</button>
                <span>Page {currentPage} sur {pageCount}</span>
                <button className="btn ghost" type="button" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}>Suivant</button>
              </nav>
            )}

            <details className="panel pediatrie-qcm-resource-catalog">
              <summary>Consulter les ressources de la banque · {database.resources.length}</summary>
              <div className="pediatrie-qcm-resource-grid">
                {database.resources.map((resource, index) => (
                  <article className="pediatrie-qcm-resource-card" key={`${resource.id}-${index}`}>
                    <p className="eyebrow">{resource.type ?? 'Ressource'}</p>
                    <h3>{resource.title}</h3>
                    {(resource.authors || resource.publisher || resource.date) && (
                      <p className="muted">
                        {[resource.authors, resource.publisher, resource.date].filter(Boolean).join(' · ')}
                      </p>
                    )}
                    {resource.file && <p className="muted">Fichier : {resource.file}</p>}
                    {resource.note && <p className="pediatrie-qcm-resource-note">{resource.note}</p>}
                  </article>
                ))}
              </div>
            </details>
          </>
        )}
      </main>
    </>
  );
}
