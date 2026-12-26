import React, { lazy, Suspense, useEffect, useId, useMemo, useState } from 'react';
import { ArrowRight, BookOpen, BrainCircuit, Check, FolderPlus, Search, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Header } from '../components/layout/Header';
import { TabBar } from '../components/layout/TabBar';
import { useLectureStore } from '../stores/lectureStore';
import { coreTabs } from '../components/layout/tabs';
import { db, type UserModule } from '../db/db';
import { pediatrieTracker, PEDIATRIE_MODULE_ID } from '../data/pediatrieTracker';
import { getPediatrieQcmHref } from '../data/pediatrieQcm';
import { otrProgramme } from '../data/otrProgramme';
import { isCustomModuleComplete, lectureCompletionPercent } from '../lib/lectureCompletion';
import { reviewedCountByLecture } from '../lib/srs';
import { readLecturePositions } from '../lib/lectureProgress';
import { loadAllLectures } from '../data/lectures';
import { deleteUserLecture } from '../lib/userLectureActions';
import { createUserModule, moveUserLecture, normalizeModuleName } from '../lib/userModules';
import { CARDS_UPDATED_EVENT } from '../lib/customCards';
import type { LectureMeta } from '../types/lecture';

const AiLectureGeneratorModal = lazy(() => import('../components/lecture/AiLectureGeneratorModal').then((module) => ({ default: module.AiLectureGeneratorModal })));

const COURSE_PAGE_SIZE = 48;
const COURSE_PAGE_INCREMENT = 48;
const MODULE_SUBFOLDERS_KEY = 'sa_module_subfolders_v1';

function readModuleSubfolders(): Record<string, string[]> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(MODULE_SUBFOLDERS_KEY) || '{}');
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {};
    return Object.fromEntries(
      Object.entries(stored).filter((entry): entry is [string, string[]] =>
        Array.isArray(entry[1]) && entry[1].every((folder) => typeof folder === 'string'),
      ),
    );
  } catch (reason) {
    console.warn('Could not read saved module subfolders.', reason);
    return {};
  }
}

const CourseProgressRing: React.FC<{ percent: number }> = ({ percent }) => {
  const gradientId = useId();
  const value = Math.max(0, Math.min(100, Math.round(percent)));
  const radius = 19;
  const circumference = 2 * Math.PI * radius;
  const complete = value >= 100;

  return (
    <span
      className={complete ? 'course-progress-ring is-complete' : 'course-progress-ring'}
      role="img"
      aria-label={`Progression : ${value} %`}
      title={`${value} % terminé`}
    >
      <svg viewBox="0 0 44 44" aria-hidden="true">
        <defs>
          <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="var(--accent)" />
            <stop offset="100%" stopColor="var(--accent-2, var(--accent))" />
          </linearGradient>
        </defs>
        <circle className="course-progress-ring-track" cx="22" cy="22" r={radius} />
        <circle
          className="course-progress-ring-value"
          cx="22"
          cy="22"
          r={radius}
          stroke={`url(#${gradientId})`}
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - value / 100)}
        />
      </svg>
      <span className="course-progress-ring-label">
        {complete ? <Check size={15} strokeWidth={3} aria-hidden="true" /> : <>{value}<small>%</small></>}
      </span>
    </span>
  );
};

function normalizeSearch(value: string) {
  return value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('fr');
}

function getQcmCountLabel(lecture: LectureMeta): string {
  return lecture.moduleId === PEDIATRIE_MODULE_ID ? 'Banque QCM' : `${lecture.quiz} QCM`;
}

export const LecturesPage: React.FC = () => {
  const { lectures, loadLectures, loading, error } = useLectureStore();
  const [modules, setModules] = useState<UserModule[]>([]);
  const [modulesLoaded, setModulesLoaded] = useState(false);
  const [selectedModuleId, setSelectedModuleId] = useState<string | null>(PEDIATRIE_MODULE_ID);
  const [query, setQuery] = useState('');
  const [interactiveOnly, setInteractiveOnly] = useState(false);
  const [isAiModalOpen, setIsAiModalOpen] = useState(false);
  const [reviewedByLecture, setReviewedByLecture] = useState<Map<string, number>>(new Map());
  const [quizResults, setQuizResults] = useState<import('../db/db').QuizResult[]>([]);
  const [cardPositions, setCardPositions] = useState<Record<string, number>>({});
  const [deletingLectureId, setDeletingLectureId] = useState<string | null>(null);
  const [movingLectureId, setMovingLectureId] = useState<string | null>(null);
  const [moduleName, setModuleName] = useState('');
  const [subfolderName, setSubfolderName] = useState('');
  const [selectedSubfolder, setSelectedSubfolder] = useState('');
  const [moduleSubfolders, setModuleSubfolders] = useState<Record<string, string[]>>({});
  const [aiCourseSeed, setAiCourseSeed] = useState<{ name: string; subfolder: string } | null>(null);
  const [creatingModule, setCreatingModule] = useState(false);
  const [operationError, setOperationError] = useState('');
  const [courseLimit, setCourseLimit] = useState(COURSE_PAGE_SIZE);

  const refreshModules = async () => {
    try {
      await db.transaction('rw', db.modules, async () => {
        const existing = await db.modules.toArray();
        if (!existing.some((module) => normalizeModuleName(module.name) === 'pediatrie')) {
          const now = Date.now();
          await db.modules.add({
            id: PEDIATRIE_MODULE_ID,
            name: 'Pédiatrie',
            createdAt: now,
            updatedAt: now,
          });
        }
      });
      setModules(await db.modules.toArray());
    } finally {
      setModulesLoaded(true);
    }
  };

  useEffect(() => {
    setModuleSubfolders(readModuleSubfolders());
    void loadLectures();
    void refreshModules().catch((reason: unknown) => setOperationError(reason instanceof Error ? reason.message : String(reason)));
    const onModulesUpdated = () => {
      void refreshModules().catch((reason: unknown) => setOperationError(reason instanceof Error ? reason.message : String(reason)));
    };
    window.addEventListener('residanat:modules-updated', onModulesUpdated);
    const onCardsUpdated = () => { void loadLectures(); };
    window.addEventListener(CARDS_UPDATED_EVENT, onCardsUpdated);
    return () => {
      window.removeEventListener('residanat:modules-updated', onModulesUpdated);
      window.removeEventListener(CARDS_UPDATED_EVENT, onCardsUpdated);
    };
  }, [loadLectures]);

  const removeLecture = async (lecture: LectureMeta) => {
    if (!lecture.isUserCreated || !lecture.userLectureId || deletingLectureId) return;
    if (!window.confirm(`Supprimer « ${lecture.name} » ? Ce cours sera supprimé de vos appareils synchronisés.`)) return;
    setOperationError('');
    setDeletingLectureId(lecture.userLectureId);
    try {
      await deleteUserLecture(lecture.userLectureId);
      await loadLectures();
    } catch (reason) {
      setOperationError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setDeletingLectureId(null);
    }
  };

  const moveLecture = async (lecture: LectureMeta, moduleId: string | null, subfolder?: string | null) => {
    if (!lecture.isUserCreated || !lecture.userLectureId || movingLectureId) return;
    setOperationError('');
    setMovingLectureId(lecture.userLectureId);
    try {
      await moveUserLecture(lecture.userLectureId, moduleId, subfolder);
      await loadLectures();
    } catch (reason) {
      setOperationError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setMovingLectureId(null);
    }
  };

  const addSubfolder = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedModule) return;
    const name = subfolderName.trim();
    if (!name) {
      setOperationError('Saisissez un nom pour le sous-dossier.');
      return;
    }
    if (name.length > 60) {
      setOperationError('Le nom du sous-dossier doit contenir 60 caractères maximum.');
      return;
    }
    const existing = selectedSubfolders;
    if (existing.some((folder) => normalizeModuleName(folder) === normalizeModuleName(name))) {
      setOperationError('Un sous-dossier porte déjà ce nom dans ce module.');
      return;
    }
    const updated = { ...moduleSubfolders, [selectedModule.id]: [...(moduleSubfolders[selectedModule.id] ?? []), name] };
    try {
      localStorage.setItem(MODULE_SUBFOLDERS_KEY, JSON.stringify(updated));
      setModuleSubfolders(updated);
      setSubfolderName('');
      setOperationError('');
      setSelectedSubfolder(name);
    } catch (reason) {
      setOperationError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const handleCreateModule = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCreatingModule(true);
    setOperationError('');
    try {
      const created = await createUserModule(moduleName);
      await refreshModules();
      setModuleName('');
      setSelectedModuleId(created.id);
      setSelectedSubfolder('');
      setQuery('');
      setInteractiveOnly(false);
    } catch (reason) {
      setOperationError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setCreatingModule(false);
    }
  };

  useEffect(() => {
    let active = true;
    loadAllLectures()
      .then(async (allLectures) => {
        const validGids = new Map<string, string>();
        for (const lecture of allLectures) {
          for (const card of lecture.cards) {
            validGids.set(`${lecture.id}.${card.id}`, lecture.id);
          }
        }
        const [counts, results] = await Promise.all([reviewedCountByLecture(validGids), db.quizResults.toArray()]);
        if (!active) return;
        setReviewedByLecture(counts);
        setQuizResults(results);
        setCardPositions(readLecturePositions());
      })
      .catch((reason: unknown) => {
        console.error('Could not load course completion progress.', reason);
      });
    return () => { active = false; };
  }, [lectures]);

  useEffect(() => {
    const refresh = async () => {
      setCardPositions(readLecturePositions());
      try { setQuizResults(await db.quizResults.toArray()); } catch (reason) { console.error('Could not load quiz completion progress.', reason); }
    };
    window.addEventListener('residanat:lecture-progress-updated', refresh);
    return () => window.removeEventListener('residanat:lecture-progress-updated', refresh);
  }, []);

  const progressPercent = (lecture: LectureMeta) => lectureCompletionPercent(
    lecture,
    Math.max(reviewedByLecture.get(lecture.id) ?? 0, (cardPositions[lecture.id] ?? -1) + 1),
    quizResults,
  );
  const moduleIsComplete = (moduleId: string) => {
    const moduleLectures = lectures.filter((lecture) => lecture.isUserCreated && lecture.moduleId === moduleId);
    return isCustomModuleComplete(moduleLectures.map(progressPercent));
  };

  const term = normalizeSearch(query);
  useEffect(() => { setCourseLimit(COURSE_PAGE_SIZE); }, [term, selectedModuleId, interactiveOnly]);
  const visibleOtrTopics = useMemo(() => otrProgramme.filter((topic) => {
    const lecture = lectures.find((item) => item.moduleId == null && (item.id === topic.lectureId || item.otrNumber === topic.number));
    if (interactiveOnly && !(lecture && lecture.cards > 0)) return false;
    return !term || normalizeSearch(`${topic.number} ${topic.title}`).includes(term);
  }), [interactiveOnly, lectures, term]);
  const otherOtrLectures = useMemo(() => lectures.filter((lecture) =>
    lecture.isUserCreated &&
    lecture.moduleId == null &&
    !otrProgramme.some((topic) => topic.lectureId === lecture.id || topic.number === lecture.otrNumber) &&
    (!interactiveOnly || lecture.cards > 0) &&
    (!term || normalizeSearch(lecture.name).includes(term)),
  ), [interactiveOnly, lectures, term]);
  const moduleLectures = useMemo(() => lectures.filter((lecture) =>
    lecture.isUserCreated &&
    lecture.moduleId === selectedModuleId,
  ), [lectures, selectedModuleId]);
  const customModuleLectures = useMemo(() => moduleLectures.filter((lecture) =>
    (!selectedSubfolder || lecture.subfolder === selectedSubfolder) &&
    (!term || normalizeSearch(lecture.name).includes(term)),
  ), [moduleLectures, selectedSubfolder, term]);
  const moduleCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const lecture of lectures) {
      if (lecture.isUserCreated && lecture.moduleId) counts.set(lecture.moduleId, (counts.get(lecture.moduleId) ?? 0) + 1);
    }
    return counts;
  }, [lectures]);
  const selectedModule = modules.find((module) => module.id === selectedModuleId);
  const subfoldersForModule = (moduleId: string) => [...new Set([
    ...(moduleId === PEDIATRIE_MODULE_ID ? pediatrieTracker.map((folder) => folder.name) : []),
    ...(moduleSubfolders[moduleId] ?? []),
    ...lectures
      .filter((lecture) => lecture.moduleId === moduleId)
      .flatMap((lecture) => lecture.subfolder ? [lecture.subfolder] : []),
  ])];
  const selectedSubfolders = selectedModule ? subfoldersForModule(selectedModule.id) : [];

  const renderShowMore = (total: number) => total > courseLimit ? (
    <button type="button" className="btn ghost btn-sm library-show-more" onClick={() => setCourseLimit((value) => value + COURSE_PAGE_INCREMENT)}>
      Afficher plus · {total - courseLimit} restants
    </button>
  ) : null;

  const renderUserActions = (lecture: LectureMeta) => {
    const isPediatrie = lecture.moduleId === PEDIATRIE_MODULE_ID;
    const qcmHref = isPediatrie
      ? getPediatrieQcmHref(lecture.subfolder, lecture.name)
      : `/lecture/${lecture.id}?tab=quiz`;
    return (
    <>
      <div className="course-actions">
        <Link to={`/lecture/${lecture.id}?tab=cards`}>Cartes</Link>
        <Link to={qcmHref}>QCM</Link>
        {lecture.isUserCreated && (
          <label className="course-move-control">
            <span className="sr-only">Déplacer {lecture.name} vers un autre module</span>
            <select
              aria-label={`Déplacer ${lecture.name} vers un autre module`}
              value={lecture.moduleId ?? ''}
              disabled={movingLectureId === lecture.userLectureId}
              onChange={(event) => void moveLecture(lecture, event.target.value || null, null)}
            >
              <option value="">Sans module</option>
              {modules.map((module) => <option key={module.id} value={module.id}>{module.name}</option>)}
            </select>
          </label>
        )}
        {lecture.isUserCreated && lecture.moduleId && subfoldersForModule(lecture.moduleId).length > 0 && (
          <label className="course-move-control">
            <span className="sr-only">Déplacer {lecture.name} vers un sous-dossier</span>
            <select
              aria-label={`Sous-dossier de ${lecture.name}`}
              value={lecture.subfolder ?? ''}
              disabled={movingLectureId === lecture.userLectureId}
              onChange={(event) => void moveLecture(lecture, lecture.moduleId ?? null, event.target.value || null)}
            >
              <option value="">Sans sous-dossier</option>
              {subfoldersForModule(lecture.moduleId).map((folder) => <option key={folder} value={folder}>{folder}</option>)}
            </select>
          </label>
        )}
        {lecture.isUserCreated && (
          <button
            type="button"
            className="course-delete"
            disabled={deletingLectureId === lecture.userLectureId}
            onClick={() => void removeLecture(lecture)}
          >
            <Trash2 size={14} aria-hidden="true" />
            {deletingLectureId === lecture.userLectureId ? 'Suppression…' : 'Supprimer'}
          </button>
        )}
      </div>
      {movingLectureId === lecture.userLectureId && <p className="muted course-operation-status" role="status">Déplacement…</p>}
    </>
    );
  };

  return (
    <>
      <Header />
      <TabBar tabs={coreTabs} />
      <main className="wrap library-wrap">
        <section className="library-heading">
          <div className="page-title-block">
            <p className="eyebrow">Votre bibliothèque de cours</p>
            <h1>{selectedModule ? selectedModule.name : 'Vos collections de révision'}</h1>
            <p className="muted">
              {selectedModule
                ? `${moduleCounts.get(selectedModule.id) ?? 0} cours dans ce module`
                : `${otrProgramme.length} cours OTR disponibles.`}
            </p>
          </div>
          <div className="library-tools" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center' }}>
            <button
              type="button"
              className="btn primary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', padding: '0.55rem 1rem' }}
              onClick={() => {
                setAiCourseSeed(null);
                setIsAiModalOpen(true);
              }}
            >
              <BrainCircuit size={16} /> {selectedModuleId === PEDIATRIE_MODULE_ID
                ? 'Générer un cours depuis les QCM'
                : 'Générer un cours par IA (PDF)'}
            </button>
            <label className="library-search" style={{ margin: 0 }}>
              <Search size={17} aria-hidden="true" />
              <span className="sr-only">Rechercher un cours</span>
              <input
                id="lecture-search"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={selectedModule ? `Rechercher dans ${selectedModule.name}…` : 'Rechercher un cours…'}
              />
            </label>
            {!selectedModule && (
              <label className="check-filter library-interactive-filter">
                <input type="checkbox" checked={interactiveOnly} onChange={(event) => setInteractiveOnly(event.target.checked)} />
                Cours avec cartes interactives uniquement
              </label>
            )}
          </div>
        </section>

        <section className="module-library-controls" aria-label="Collections de cours">
          <div className="module-section-list" role="group" aria-label="Choisir une collection">
            <button
              type="button"
              className={`module-section-button${selectedModuleId === null ? ' is-active' : ''}`}
              aria-pressed={selectedModuleId === null}
              onClick={() => { setSelectedModuleId(null); setSelectedSubfolder(''); setInteractiveOnly(false); }}
            >
              <span><strong>OTR</strong><small>Cours disponibles</small></span>
              <span className="module-section-count">{otrProgramme.length + otherOtrLectures.length}</span>
            </button>
            {modules.map((module) => {
              const finished = moduleIsComplete(module.id);
              return (
                <button
                  type="button"
                  key={module.id}
                  className={`module-section-button${selectedModuleId === module.id ? ' is-active' : ''}`}
                  aria-pressed={selectedModuleId === module.id}
                  onClick={() => { setSelectedModuleId(module.id); setSelectedSubfolder(''); setInteractiveOnly(false); }}
                >
                  <span>
                    <strong>{module.name}</strong>
                    <small>{module.id === PEDIATRIE_MODULE_ID ? 'Module intégré' : 'Module personnel'}</small>
                    {finished && <small className="module-finished-status" role="status">Module terminé</small>}
                  </span>
                  <span className="module-section-count">
                    {module.id === PEDIATRIE_MODULE_ID
                      ? pediatrieTracker.reduce((total, folder) => total + folder.topics.length, 0)
                      : moduleCounts.get(module.id) ?? 0}
                  </span>
                </button>
              );
            })}
          </div>
          <form className="module-create-form" onSubmit={(event) => void handleCreateModule(event)}>
            <label className="field-label" htmlFor="new-module-name">Créer un module personnel</label>
            <div className="module-create-fields">
              <input
                id="new-module-name"
                type="text"
                value={moduleName}
                maxLength={60}
                onChange={(event) => setModuleName(event.target.value)}
                placeholder="Ex. Pédiatrie"
                aria-describedby={operationError ? 'module-create-error' : undefined}
              />
              <button className="btn ghost btn-sm" type="submit" disabled={creatingModule}>
                <FolderPlus size={15} aria-hidden="true" />
                {creatingModule ? 'Création…' : 'Créer'}
              </button>
            </div>
          </form>
        </section>

        <section className="library-results" aria-label={selectedModule ? `Cours du module ${selectedModule.name}` : 'Cours OTR'}>
          {loading && <p className="muted" role="status">Chargement des cours interactifs…</p>}
          {error && <p className="notice error" role="alert">Impossible de charger les cours : {error}</p>}
          {operationError && <p id="module-create-error" className="notice error" role="alert">Impossible de modifier la bibliothèque : {operationError}</p>}

          {!selectedModule && !modulesLoaded && <p className="muted" role="status">Chargement des modules…</p>}
          {!selectedModule && modulesLoaded && (
            <>
              <div className="library-section-heading">
                <div><p className="eyebrow">Collection intégrée</p><h2>Orthopédie, traumatologie et rhumatologie</h2></div>
                <span className="muted">{visibleOtrTopics.length + otherOtrLectures.length} cours affichés</span>
              </div>
              {visibleOtrTopics.length + otherOtrLectures.length === 0 ? (
                <p className="library-empty">
                  <BookOpen size={20} aria-hidden="true" />
                  {term ? 'Aucun cours ne correspond à cette recherche.' : 'Aucun cours disponible pour le moment.'}
                </p>
              ) : (
                <div className="course-grid library-course-grid">
                  {visibleOtrTopics.slice(0, courseLimit).map((topic) => {
                    const lecture = lectures.find((item) => item.moduleId == null && (item.id === topic.lectureId || item.otrNumber === topic.number));
                    return <article key={topic.number} className={lecture ? 'course-card' : 'course-card course-card-coming-soon'}>
                      <div className="course-card-topline">
                        <span className="course-index">{String(topic.number).padStart(2, '0')}</span>
                        <div className="course-card-topline-right">
                          {lecture && <CourseProgressRing percent={progressPercent(lecture)} />}
                          {lecture
                            ? <Link className="course-open" to={`/lecture/${lecture.id}`} aria-label={`Ouvrir ${topic.title}`}><ArrowRight size={16} aria-hidden="true" /></Link>
                            : <span className="course-coming-soon">Bientôt</span>}
                        </div>
                      </div>
                      {lecture ? (
                        <>
                          <Link className="text-link course-title-link" to={`/lecture/${lecture.id}`}><h2>{topic.title}</h2></Link>
                          <p className="course-counts">{lecture.cards} cartes · {getQcmCountLabel(lecture)}</p>
                          {renderUserActions(lecture)}
                        </>
                      ) : (
                        <>
                          <h2 className="course-title">{topic.title}</h2>
                          <p className="course-coming-soon-copy">Les cartes et exercices interactifs seront ajoutés bientôt.</p>
                          <button
                            type="button"
                            className="btn ghost btn-sm"
                            style={{ marginTop: '0.5rem', width: '100%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.35rem', fontSize: '0.8rem' }}
                            onClick={() => {
                              setAiCourseSeed({ name: topic.title, subfolder: '' });
                              setIsAiModalOpen(true);
                            }}
                          >
                            <BrainCircuit size={14} /> Créer le cours avec l’IA
                          </button>
                        </>
                      )}
                    </article>;
                  })}
                  {otherOtrLectures.slice(0, courseLimit).map((lecture) => (
                    <article key={lecture.id} className="course-card">
                      <div className="course-card-topline">
                        <span className="course-index">OTR</span>
                        <div className="course-card-topline-right">
                          <CourseProgressRing percent={progressPercent(lecture)} />
                          <Link className="course-open" to={`/lecture/${lecture.id}`} aria-label={`Ouvrir ${lecture.name}`}><ArrowRight size={16} aria-hidden="true" /></Link>
                        </div>
                      </div>
                      <Link className="text-link course-title-link" to={`/lecture/${lecture.id}`}><h2>{lecture.name}</h2></Link>
                      <p className="course-counts">{lecture.cards} cartes · {getQcmCountLabel(lecture)}</p>
                      {renderUserActions(lecture)}
                    </article>
                  ))}
                </div>
              )}
              {renderShowMore(visibleOtrTopics.length + otherOtrLectures.length)}
            </>
          )}

          {selectedModule && (
            <>
              <div className="library-section-heading">
                <div>
                  <p className="eyebrow">{selectedModule.id === PEDIATRIE_MODULE_ID ? 'Module intégré' : 'Module personnel · privé et synchronisé'}</p>
                  <h2>{selectedModule.name}</h2>
                  {moduleIsComplete(selectedModule.id) && <p className="module-finished-status" role="status">Module terminé · tous les cours sont complets</p>}
                </div>
                <span className="muted">
                  {selectedModule.id === PEDIATRIE_MODULE_ID
                    ? `${pediatrieTracker.reduce((total, folder) => total + folder.topics.filter((topic) => !term || normalizeSearch(`${topic.number} ${topic.title} ${folder.name}`).includes(term)).length, 0)} sujets`
                    : `${customModuleLectures.length} cours affichés`}
                </span>
              </div>
              <form className="module-create-form" onSubmit={addSubfolder}>
                <label className="field-label" htmlFor="new-subfolder-name">Ajouter un sous-dossier</label>
                <div className="module-create-fields">
                  <input
                    id="new-subfolder-name"
                    type="text"
                    value={subfolderName}
                    maxLength={60}
                    onChange={(event) => setSubfolderName(event.target.value)}
                    placeholder="Nom du sous-dossier"
                    aria-describedby={operationError ? 'module-create-error' : undefined}
                  />
                  <button className="btn ghost btn-sm" type="submit">
                    <FolderPlus size={15} aria-hidden="true" /> Ajouter
                  </button>
                </div>
              </form>

              {selectedModule.id === PEDIATRIE_MODULE_ID ? (
                <>
                  <section className="panel pediatrie-qcm-library-link">
                    <div>
                      <p className="eyebrow">Banque pédiatrique</p>
                      <h3>QCM classés par module, cours et ressource</h3>
                    </div>
                    <Link className="btn" to="/pediatrie-qcm">Ouvrir la banque QCM</Link>
                  </section>
                  {pediatrieTracker.map((folder) => {
                    const topics = folder.topics.filter((topic) => !term || normalizeSearch(`${topic.number} ${topic.title} ${folder.name}`).includes(term));
                    if (topics.length === 0) return null;
                    return (
                      <section className="other-lectures-section" key={folder.name}>
                        <div className="library-section-heading">
                          <div><p className="eyebrow">Sous-dossier Pédiatrie</p><h3>{folder.name}</h3></div>
                          <span className="muted">{topics.length} cours</span>
                        </div>
                        <div className="course-grid library-course-grid">
                          {topics.map((topic) => {
                            const lecture = lectures.find((candidate) =>
                              candidate.isUserCreated &&
                              candidate.moduleId === PEDIATRIE_MODULE_ID &&
                              candidate.subfolder === folder.name &&
                              normalizeSearch(candidate.name) === normalizeSearch(topic.title),
                            );
                            return (
                              <article key={topic.number} className={lecture ? 'course-card' : 'course-card course-card-coming-soon'}>
                                <div className="course-card-topline">
                                  <span className="course-index">{String(topic.number).padStart(2, '0')}</span>
                                  <div className="course-card-topline-right">
                                    {lecture && <CourseProgressRing percent={progressPercent(lecture)} />}
                                    {lecture ? (
                                      <Link className="course-open" to={`/lecture/${lecture.id}`} aria-label={`Ouvrir ${topic.title}`}>
                                        <ArrowRight size={16} aria-hidden="true" />
                                      </Link>
                                    ) : <span className="course-coming-soon">Bientôt</span>}
                                  </div>
                                </div>
                                <h2 className="course-title">{topic.title}</h2>
                                {lecture ? (
                                  <>
                                    <p className="course-counts">
                                      <span>{lecture.cards} cartes</span><span aria-hidden="true">·</span>
                                      <span>{getQcmCountLabel(lecture)}</span><span aria-hidden="true">·</span>
                                    </p>
                                    {renderUserActions(lecture)}
                                  </>
                                ) : (
                                  <>
                                    <p className="course-coming-soon-copy">Les cartes et exercices interactifs seront ajoutés bientôt.</p>
                                    <button
                                      type="button"
                                      className="btn ghost btn-sm"
                                      style={{ marginTop: '0.5rem', width: '100%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.35rem', fontSize: '0.8rem' }}
                                      onClick={() => {
                                        setAiCourseSeed({ name: topic.title, subfolder: folder.name });
                                        setSelectedSubfolder(folder.name);
                                        setIsAiModalOpen(true);
                                      }}
                                    >
                                      <BrainCircuit size={14} /> Créer le cours avec l’IA
                                    </button>
                                  </>
                                )}
                              </article>
                            );
                          })}
                        </div>
                      </section>
                    );
                  })}
                  {moduleLectures.some((lecture) => !pediatrieTracker.some((folder) => folder.topics.some((topic) =>
                    lecture.subfolder === folder.name && normalizeSearch(topic.title) === normalizeSearch(lecture.name),
                  ))) && (
                    <section className="other-lectures-section">
                      <div className="library-section-heading"><div><p className="eyebrow">Cours ajoutés</p><h3>Autres cours de Pédiatrie</h3></div></div>
                      <div className="course-grid library-course-grid">
                        {moduleLectures.filter((lecture) => !pediatrieTracker.some((folder) => folder.topics.some((topic) =>
                          lecture.subfolder === folder.name && normalizeSearch(topic.title) === normalizeSearch(lecture.name),
                        ))).map((lecture) => (
                          <article key={lecture.id} className="course-card">
                            <Link className="text-link course-title-link" to={`/lecture/${lecture.id}`}><h2>{lecture.name}</h2></Link>
                            <p className="course-counts">{lecture.cards} cartes · {getQcmCountLabel(lecture)}</p>
                            {renderUserActions(lecture)}
                          </article>
                        ))}
                      </div>
                    </section>
                  )}
                  {selectedSubfolders.filter((folder) => !pediatrieTracker.some((topicFolder) => topicFolder.name === folder)).map((folder) => (
                    <section className="other-lectures-section" key={folder}>
                      <div className="library-section-heading"><div><p className="eyebrow">Sous-dossier Pédiatrie</p><h3>{folder}</h3></div></div>
                      <div className="course-grid library-course-grid">
                        {moduleLectures.filter((lecture) => lecture.subfolder === folder).map((lecture) => (
                          <article key={lecture.id} className="course-card">
                            <Link className="text-link course-title-link" to={`/lecture/${lecture.id}`}><h2>{lecture.name}</h2></Link>
                            <p className="course-counts">{lecture.cards} cartes · {getQcmCountLabel(lecture)}</p>
                            {renderUserActions(lecture)}
                          </article>
                        ))}
                      </div>
                    </section>
                  ))}
                </>
              ) : (
                <>
                  {selectedSubfolders.length > 0 && (
                    <div className="module-section-list" role="group" aria-label="Filtrer par sous-dossier">
                      <button type="button" className={`module-section-button${selectedSubfolder === '' ? ' is-active' : ''}`} aria-pressed={selectedSubfolder === ''} onClick={() => setSelectedSubfolder('')}>
                        <span><strong>Tous les sous-dossiers</strong></span>
                      </button>
                      {selectedSubfolders.map((folder) => (
                        <button type="button" className={`module-section-button${selectedSubfolder === folder ? ' is-active' : ''}`} aria-pressed={selectedSubfolder === folder} key={folder} onClick={() => setSelectedSubfolder(folder)}>
                          <span><strong>{folder}</strong></span>
                          <span className="module-section-count">{moduleLectures.filter((lecture) => lecture.subfolder === folder).length}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {customModuleLectures.length === 0 ? (
                    <p className="library-empty">
                      <BookOpen size={20} aria-hidden="true" />
                      {term || selectedSubfolder ? 'Aucun cours ne correspond à ces filtres.' : 'Ce module est encore vide. Générez un cours pour commencer.'}
                    </p>
                  ) : (
                    <div className="course-grid library-course-grid">
                      {customModuleLectures.slice(0, courseLimit).map((lecture) => (
                        <article key={lecture.id} className="course-card">
                          <div className="course-card-topline">
                            <span className="course-index">{String(lecture.cards).padStart(2, '0')} cartes</span>
                            <div className="course-card-topline-right">
                              <CourseProgressRing percent={progressPercent(lecture)} />
                              <Link className="course-open" to={`/lecture/${lecture.id}`} aria-label={`Ouvrir ${lecture.name}`}>
                                <ArrowRight size={16} aria-hidden="true" />
                              </Link>
                            </div>
                          </div>
                          <Link className="text-link course-title-link" to={`/lecture/${lecture.id}`}><h2>{lecture.name}</h2></Link>
                          <p className="course-counts">
                            <span>{lecture.cards} cartes</span><span aria-hidden="true">·</span>
                            <span>{getQcmCountLabel(lecture)}</span><span aria-hidden="true">·</span>
                          </p>
                          {renderUserActions(lecture)}
                        </article>
                      ))}
                    </div>
                  )}
                  {renderShowMore(customModuleLectures.length)}
                </>
              )}
            </>
          )}
        </section>
      </main>

      {isAiModalOpen && (
        <Suspense fallback={null}>
          <AiLectureGeneratorModal
            isOpen
            onClose={() => setIsAiModalOpen(false)}
            initialModuleId={selectedModuleId ?? undefined}
            initialName={aiCourseSeed?.name}
            initialSubfolder={aiCourseSeed?.subfolder}
          />
        </Suspense>
      )}
    </>
  );
};
