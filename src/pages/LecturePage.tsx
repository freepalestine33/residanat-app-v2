import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, BookOpenText, Check, Clipboard, Layers3, ListChecks, Pencil, RotateCcw, StickyNote, Trash2, X } from 'lucide-react';
import { Header } from '../components/layout/Header';
import { TabBar } from '../components/layout/TabBar';
import { coreTabs } from '../components/layout/tabs';
import { loadLectureById, loadLecturePdf } from '../data/lectures';
import { getPediatrieQcmHref } from '../data/pediatrieQcm';
import { PEDIATRIE_MODULE_ID } from '../data/pediatrieTracker';
import { LectureNotFoundError } from '../lib/content';
import { isCorrectSelection } from '../lib/answers';
import { loadLectureAnswers, restartLectureAnswers, saveQuizResult } from '../lib/quizHistory';
import { filterQuizQuestions, summarizeQuiz } from '../lib/quizSummary';
import { Rating, review } from '../lib/srs';
import { CardWebSearchButton } from '../components/ui/CardWebSearchButton';
import { CardHighlightButton, CardHighlightText } from '../components/ui/CardHighlight';
import { CardNoteControl } from '../components/ui/CardNoteControl';
import { CardSpeakButton } from '../components/ui/CardSpeakButton';
import { CardAddControl } from '../components/ui/CardAddControl';
import { CardEditControl } from '../components/ui/CardEditControl';
import { QcmQuestionActions } from '../components/ui/QcmQuestionActions';
import { NoteAudioPlayer } from '../components/ui/NoteAudioPlayer';
import { NoteImage } from '../components/ui/NoteImage';
import { NoteMemo } from '../components/ui/NoteMemo';
import { isPhotoLink, PhotoLinkPreview } from '../components/ui/PhotoLinkPreview';
import { NoteVideoList } from '../components/ui/NoteVideos';
import { CARDS_UPDATED_EVENT } from '../lib/customCards';
import { deleteGeneratedLecture } from '../lib/userLectureActions';
import { loadLegacyNotes, type LegacyNote } from '../lib/legacyNotes';
import { readLecturePosition, readLectureSection, saveLecturePosition, saveLectureSection } from '../lib/lectureProgress';
import type { Lecture } from '../lib/schema';
import { db } from '../db/db';
import { queueSyncChange } from '../lib/syncEvents';
import { useCardStore } from '../stores/cardStore';
import { useNoteStore } from '../stores/noteStore';
import { useProgressStore } from '../stores/progressStore';
import type { Note } from '../types/note';

function persistLecturePosition(lectureId: string, index: number) {
  void saveLecturePosition(lectureId, index).catch((reason: unknown) => console.error('Could not save the card position.', reason));
}

function persistLectureSection(lectureId: string, section: Section) {
  void saveLectureSection(lectureId, section).catch((reason: unknown) => console.error('Could not save the lecture section.', reason));
}

type Section = 'overview' | 'cards' | 'quiz' | 'notes';
const sections: Array<{ id: Section; label: string; icon: typeof BookOpenText; count?: (lecture: Lecture) => number }> = [
  { id: 'overview', label: 'Résumé', icon: BookOpenText },
  { id: 'cards', label: 'Cartes', icon: Layers3, count: (lecture) => lecture.cards.length },
  { id: 'quiz', label: 'QCM', icon: ListChecks, count: (lecture) => lecture.quiz.length },
  { id: 'notes', label: 'Notes', icon: StickyNote },
];

function QcmActionsGuide() {
  return (
    <details className="qcm-actions-guide">
      <summary>Icônes et actions de cette question</summary>
      <div className="qcm-actions-guide-content">
        <p><strong>🏷 Tags</strong> : ajouter ou modifier les tags de la question, par exemple « hyper tombables » ou « à revoir » ; ils servent aussi de filtres.</p>
        <p><strong>⌕ Rechercher</strong> : copier le contexte, l’énoncé et toutes les propositions, puis lancer une recherche Google.</p>
        <p><strong>💬 Commentaire / notes</strong> : ouvrir une note personnelle pour un moyen mnémotechnique, un rappel ou une correction. Les notes restent sur cet appareil.</p>
        <p><strong>⋯ Options</strong> : <em>Changer de cours</em> réattribue la question à un cours ou à « Non classé » ; <em>Modifier la clé</em> permet de corriger les bonnes réponses. Ces changements sont enregistrés localement et signalés par « modifié ».</p>
        <p><strong>Éliminer (○ / ×)</strong> : barrer une proposition puis cliquer de nouveau pour la restaurer ; indisponible après vérification.</p>
        <p><strong>Vérifier</strong> : soumettre les choix. Le score est tout ou rien : toutes les bonnes réponses doivent être cochées, sans réponse en trop. Un son indique le résultat.</p>
        <p><strong>Recommencer</strong> : effacer la réponse et les éliminations. <strong>🔊 Justification</strong> : lire l’explication avec la synthèse vocale du navigateur (voix française si disponible) ; cliquer de nouveau pour arrêter.</p>
        <p className="muted">Tags, notes, modifications, résultats, favoris et éliminations sont enregistrés dans le stockage local du navigateur sur cet appareil.</p>
      </div>
    </details>
  );
}

function getHttpLink(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch {
    return '';
  }
}

export default function LecturePage() {
  const { id = '' } = useParams();
  const [searchParams] = useSearchParams();
  const [lecture, setLecture] = useState<Lecture | null>(null);
  const [editingKeys, setEditingKeys] = useState(false);
  const [keysDraft, setKeysDraft] = useState('');
  const [keysEditable, setKeysEditable] = useState(false);
  const [keysSaving, setKeysSaving] = useState(false);
  const navigate = useNavigate();
  const [deletingLecture, setDeletingLecture] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [keysError, setKeysError] = useState('');
  const [uploadedPdf, setUploadedPdf] = useState<{ url: string; name?: string } | null>(null);
  const [pdfError, setPdfError] = useState('');
  const [error, setError] = useState('');
  const [notFound, setNotFound] = useState(false);
  const [section, setSection] = useState<Section>('overview');
  const [activeCardIndex, setActiveCardIndex] = useState(0);
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [reviewed, setReviewed] = useState<Record<string, boolean>>({});
  const [selections, setSelections] = useState<Record<string, string[]>>({});
  const [quizResults, setQuizResults] = useState<Record<string, boolean>>({});
  const [quizKeyOverrides, setQuizKeyOverrides] = useState<Record<string, boolean[]>>(() => {
    try { return JSON.parse(localStorage.getItem('residanat:qcm-key-overrides:v1') || '{}') as Record<string, boolean[]>; } catch { return {}; }
  });
  const [activeQuizIndex, setActiveQuizIndex] = useState(0);
  const [quizSummaryOpen, setQuizSummaryOpen] = useState(false);
  const [quizIncorrectOnly, setQuizIncorrectOnly] = useState(false);
  const [retryingQuizIds, setRetryingQuizIds] = useState<Record<string, boolean>>({});
  const [sourceCardId, setSourceCardId] = useState<string | null>(null);
  const [copiedCardId, setCopiedCardId] = useState<string | null>(null);
  const [copyError, setCopyError] = useState('');
  const [resultError, setResultError] = useState('');
  const [restartError, setRestartError] = useState('');
  const [restartNotice, setRestartNotice] = useState('');
  const [restartingAnswers, setRestartingAnswers] = useState(false);
  const userNavigatedRef = useRef(false);
  const userSectionRef = useRef(false);
  const { refreshDueCount } = useCardStore();
  const { loadStats } = useProgressStore();
  const notes = useNoteStore((state) => state.notes);
  const notesLoading = useNoteStore((state) => state.loading);
  const notesError = useNoteStore((state) => state.error);
  const loadNotes = useNoteStore((state) => state.loadNotes);
  const [legacyNotes, setLegacyNotes] = useState<LegacyNote[]>([]);
  const [legacyNotesError, setLegacyNotesError] = useState('');

  useEffect(() => {
    void loadNotes();
    loadLegacyNotes()
      .then(setLegacyNotes)
      .catch(() => setLegacyNotesError('Les anciennes notes ne peuvent pas être lues dans ce navigateur.'));
  }, [loadNotes]);

  const lectureNotes = useMemo(() => {
    if (!lecture) return [];
    const belongsToLecture = (rel: string) => {
      const separator = rel.indexOf(':');
      if (separator < 0) return false;
      const subject = rel.slice(separator + 1);
      return subject === lecture.id || subject.startsWith(`${lecture.id}.`);
    };
    const currentNotes = notes
      .filter((note) => belongsToLecture(note.rel))
      .map((note) => ({ key: `note-${note.syncId ?? note.id}`, note, legacy: false }));
    const oldNotes = legacyNotes
      .filter((note) => belongsToLecture(note.rel))
      .map((note) => ({ key: `legacy-${note.id}`, note, legacy: true }));
    return [...currentNotes, ...oldNotes].sort((a, b) => {
      const updated = (note: Note | LegacyNote) => 'updated' in note ? note.updated : Date.parse(note.timestamp ?? '') || 0;
      return updated(b.note) - updated(a.note);
    });
  }, [lecture, notes, legacyNotes]);

  useEffect(() => {
    let active = true;
    setLecture(null);
    setEditingKeys(false);
    setKeysEditable(false);
    setKeysError('');
    setDeleteError('');
    setUploadedPdf(null);
    setPdfError('');
    setError('');
    setNotFound(false);
    setActiveCardIndex(0);
    userNavigatedRef.current = false;
    userSectionRef.current = false;
    setRevealed({});
    setReviewed({});
    setSelections({});
    setQuizResults({});
    setActiveQuizIndex(0);
    setQuizSummaryOpen(false);
    setQuizIncorrectOnly(false);
    setRetryingQuizIds({});
    setSourceCardId(null);
    setCopiedCardId(null);
    setCopyError('');
    setResultError('');
    setRestartError('');
    setRestartNotice('');
    setRestartingAnswers(false);
    loadLectureById(id)
      .then(async (data) => {
        if (!active) return;
        setLecture(data);
        setKeysEditable(Boolean(await db.userLectures.get(id)));
      })
      .catch((reason: unknown) => {
        if (!active) return;
        setNotFound(reason instanceof LectureNotFoundError);
        setError(reason instanceof Error ? reason.message : String(reason));
      });
    // Restore the quiz answers already validated for this lecture.
    loadLectureAnswers(id)
      .then((saved) => {
        if (!active) return;
        setSelections(saved.selections);
        setQuizResults(saved.quizResults);
      })
      .catch((reason: unknown) => {
        if (active) console.error('Could not restore the saved quiz answers.', reason);
      });
    let pdfUrl: string | undefined;
    loadLecturePdf(id)
      .then((pdf) => {
        if (!active || !pdf) return;
        pdfUrl = URL.createObjectURL(pdf.blob);
        setUploadedPdf({ url: pdfUrl, name: pdf.name });
      })
      .catch((reason: unknown) => {
        if (active) setPdfError(reason instanceof Error ? reason.message : String(reason));
      });
    return () => {
      active = false;
      if (pdfUrl) URL.revokeObjectURL(pdfUrl);
    };
  }, [id]);

  const deleteGenerated = async () => {
    if (!lecture || deletingLecture) return;
    const confirmed = window.confirm(
      `Supprimer le cours généré « ${lecture.name} » ? Toutes ses cartes (y compris celles que vous avez ajoutées ou modifiées) et ses points clés seront supprimés de vos appareils synchronisés. Vous pourrez ensuite le générer à nouveau.`,
    );
    if (!confirmed) return;
    setDeleteError('');
    setDeletingLecture(true);
    try {
      await deleteGeneratedLecture(lecture.id);
      navigate('/lectures');
    } catch (reason) {
      setDeleteError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setDeletingLecture(false);
    }
  };

  const saveLectureKeys = async () => {
    if (!lecture || keysSaving) return;
    const keys = keysDraft.split('\n').map((item) => item.trim()).filter(Boolean);
    setKeysSaving(true);
    setKeysError('');
    try {
      const stored = await db.userLectures.get(lecture.id);
      if (!stored) throw new Error('Ce cours ne peut pas être modifié ici.');
      const content = { ...stored.content, keys };
      const updatedAt = Date.now();
      await db.userLectures.put({ ...stored, content, updatedAt });
      await queueSyncChange('lectures', lecture.id, 'upsert', {
        id: lecture.id,
        name: stored.name,
        content,
        updated_at: new Date(updatedAt).toISOString(),
        deleted_at: null,
      });
      setLecture((current) => current ? { ...current, keys } : current);
      setEditingKeys(false);
    } catch (reason) {
      setKeysError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setKeysSaving(false);
    }
  };

  useEffect(() => {
    const onCardsUpdated = () => {
      void loadLectureById(id)
        .then((data) => setLecture(data))
        .catch(() => undefined);
    };
    window.addEventListener(CARDS_UPDATED_EVENT, onCardsUpdated);
    return () => window.removeEventListener(CARDS_UPDATED_EVENT, onCardsUpdated);
  }, [id]);

  // Resume the lecture at the card reached last time (locally, or synced from another device).
  useEffect(() => {
    if (!lecture || userNavigatedRef.current) return;
    const saved = readLecturePosition(lecture.id);
    if (saved === null) return;
    setActiveCardIndex(Math.max(0, Math.min(saved, lecture.cards.length - 1)));
  }, [lecture]);

  useEffect(() => {
    if (!lecture) return;
    // Custom cards can be added or removed while this page is open. Keep the
    // selected position valid when the refreshed lecture has fewer cards.
    setActiveCardIndex((index) => Math.min(index, Math.max(0, lecture.cards.length - 1)));
  }, [lecture]);

  useEffect(() => {
    if (!lecture) return;
    const onProgressUpdated = () => {
      if (!userNavigatedRef.current) {
        const savedIndex = readLecturePosition(lecture.id);
        if (savedIndex !== null) setActiveCardIndex(Math.max(0, Math.min(savedIndex, lecture.cards.length - 1)));
      }
      if (!userSectionRef.current) {
        const savedSection = readLectureSection(lecture.id);
        if (savedSection) setSection(savedSection);
      }
    };
    window.addEventListener('residanat:lecture-progress-updated', onProgressUpdated);
    return () => window.removeEventListener('residanat:lecture-progress-updated', onProgressUpdated);
  }, [lecture]);

  useEffect(() => {
    const requested = searchParams.get('tab');
    if (sections.some((item) => item.id === requested)) {
      userSectionRef.current = true;
      setSection(requested as Section);
      return;
    }
    setSection(readLectureSection(id) ?? 'overview');
  }, [id, searchParams]);

  const focusId = searchParams.get('focus');

  useEffect(() => {
    if (!lecture || !focusId) return;
    if (section === 'cards') {
      const index = lecture.cards.findIndex((card) => card.id === focusId);
      if (index >= 0) {
        userNavigatedRef.current = true;
        setActiveCardIndex(index);
        persistLecturePosition(lecture.id, index);
      }
      return;
    }
    const target = document.getElementById(`focus-${focusId}`);
    if (!target) return;
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    target.classList.add('focus-highlight');
    const timer = window.setTimeout(() => target.classList.remove('focus-highlight'), 2200);
    return () => window.clearTimeout(timer);
  }, [lecture, focusId, section]);

  const goToCard = (index: number) => {
    if (!lecture) return;
    userNavigatedRef.current = true;
    const clamped = Math.max(0, Math.min(index, lecture.cards.length - 1));
    setActiveCardIndex(clamped);
    persistLecturePosition(lecture.id, clamped);
  };

  useEffect(() => {
    if (!lecture || !sourceCardId || section !== 'cards') return;
    if (lecture.cards[activeCardIndex]?.id !== sourceCardId) return;
    document.getElementById('lecture-source-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setSourceCardId(null);
  }, [lecture, section, activeCardIndex, sourceCardId]);

  const selectSection = (next: Section) => {
    userSectionRef.current = true;
    setSection(next);
    persistLectureSection(id, next);
  };

  const openSourceCard = (cardId: string) => {
    if (!lecture) return;
    const index = lecture.cards.findIndex((card) => card.id === cardId);
    if (index < 0) return;
    setSourceCardId(cardId);
    selectSection('cards');
    goToCard(index);
  };

  const rateCard = async (cardId: string, rating: Exclude<Rating, Rating.Manual>) => {
    if (!lecture) return;
    try {
      await review(`${lecture.id}.${cardId}`, rating);
      setReviewed((state) => ({ ...state, [cardId]: true }));
      await Promise.all([refreshDueCount(), loadStats()]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const copyCardText = async (cardId: string, question: string, answer: string) => {
    setCopyError('');
    if (!navigator.clipboard?.writeText) {
      setCopyError('La copie dans le presse-papiers n’est pas disponible dans ce navigateur.');
      return;
    }
    try {
      await navigator.clipboard.writeText(`${question}\n${answer}`);
      setCopiedCardId(cardId);
    } catch (reason) {
      setCopyError(`Impossible de copier cette carte : ${reason instanceof Error ? reason.message : String(reason)}`);
    }
  };

  const verifyQuiz = async (questionId: string, correct: boolean, selected: string[]) => {
    if (!lecture) return;
    try {
      await saveQuizResult(lecture.id, questionId, 'quiz', correct, selected);
      setQuizResults((state) => ({ ...state, [questionId]: correct }));
      setRetryingQuizIds((state) => ({ ...state, [questionId]: false }));
      setResultError('');
    } catch (reason) {
      setResultError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const restartAnswers = async () => {
    if (!lecture || restartingAnswers) return;
    const confirmed = window.confirm(
      'Recommencer les QCM de ce cours ? Toutes les réponses enregistrées et les révisions programmées pour ces questions seront supprimées. Les cartes, leur progression, les notes et le contenu du cours seront conservés.',
    );
    if (!confirmed) return;

    setRestartError('');
    setRestartNotice('');
    setResultError('');
    setRestartingAnswers(true);
    try {
      await restartLectureAnswers(lecture.id);
      setSelections({});
      setQuizResults({});
      setActiveQuizIndex(0);
      setQuizSummaryOpen(false);
      setQuizIncorrectOnly(false);
      setRetryingQuizIds({});
      setRestartNotice('Les réponses des QCM ont été réinitialisées.');
    } catch (reason) {
      setRestartError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setRestartingAnswers(false);
    }
  };

  useEffect(() => {
    const questionCount = lecture ? filterQuizQuestions(lecture.quiz, quizResults, quizIncorrectOnly).length : 0;
    if (activeQuizIndex >= questionCount) setActiveQuizIndex(Math.max(0, questionCount - 1));
  }, [activeQuizIndex, lecture, quizResults, quizIncorrectOnly]);

  if (error && !lecture) {
    return <><Header /><TabBar tabs={coreTabs} /><main className="wrap"><section className="panel"><p className="eyebrow">{notFound ? 'Cours introuvable' : 'Erreur de chargement'}</p><h2>{notFound ? 'Ce cours n’est pas disponible.' : 'Le cours ne peut pas être chargé.'}</h2><p className="muted">{notFound ? 'Vérifiez le lien ou choisissez un cours dans la liste.' : 'Réessayez plus tard, ou revenez à la liste des cours.'}</p>{!notFound && <p className="muted">{error}</p>}<Link className="btn ghost" to="/lectures">Retour aux cours</Link></section></main></>;
  }
  if (!lecture) {
    return <><Header /><TabBar tabs={coreTabs} /><main className="wrap"><p className="muted" role="status">Chargement du cours…</p></main></>;
  }

  const overviewSpeech = [
    lecture.name,
    lecture.keys.length ? `Points clés. ${lecture.keys.join('. ')}` : '',
    lecture.contrasts.length ? `Contrastes à retenir. ${lecture.contrasts.join('. ')}` : '',
  ].filter(Boolean).join('. ');
  const quizSummary = summarizeQuiz(lecture.quiz.map((question) => question.id), quizResults);
  const quizReviewQuestions = filterQuizQuestions(lecture.quiz, quizResults, quizIncorrectOnly);
  const renderQuizSources = (cardIds: string[]) => {
    const linkedCards = cardIds.filter((cardId) => lecture.cards.some((card) => card.id === cardId));
    if (!linkedCards.length) return null;
    return (
      <div className="quiz-source-links" aria-label="Cartes sources">
        {linkedCards.map((cardId) => (
          <button key={cardId} className="btn ghost btn-sm" type="button" onClick={() => openSourceCard(cardId)}>
            Voir la source · Carte {cardId}
          </button>
        ))}
      </div>
    );
  };

  const toggleIncorrectQuizFilter = () => {
    const showOnlyIncorrect = !quizIncorrectOnly;
    setQuizIncorrectOnly(showOnlyIncorrect);
    setActiveQuizIndex(0);
    if (showOnlyIncorrect) {
      setSelections((current) => {
        const next = { ...current };
        for (const question of lecture.quiz) {
          if (quizResults[question.id] !== true) next[question.id] = [];
        }
        return next;
      });
      setRetryingQuizIds((current) => {
        const next = { ...current };
        for (const question of lecture.quiz) {
          if (quizResults[question.id] !== true) next[question.id] = true;
        }
        return next;
      });
    } else {
      setRetryingQuizIds({});
    }
  };

  return (
    <>
      <Header />
      <TabBar tabs={coreTabs} />
      <main className="wrap">
        {resultError && <p className="notice error" role="alert">Impossible d’enregistrer le résultat localement : {resultError}</p>}
        {restartError && <p className="notice error" role="alert">Impossible de réinitialiser les réponses : {restartError}</p>}
        {restartNotice && <p className="notice success" role="status">{restartNotice}</p>}
        {copyError && <p className="notice error" role="alert">{copyError}</p>}
        <nav className="lecture-topbar" aria-label="Retour à la liste des cours">
          <Link className="back-link" to="/lectures">
            <span className="back-link-icon"><ArrowLeft size={16} strokeWidth={2.4} aria-hidden="true" /></span>
            <span className="back-link-label">Tous les cours</span>
          </Link>
        </nav>
        <section className="panel">
          <p className="eyebrow">Cours interactif · {lecture.id}</p>
          <h2>{lecture.name}</h2>
          <p className="muted">
            {lecture.cards.length} cartes · {lecture.moduleId === PEDIATRIE_MODULE_ID ? 'Banque QCM pédiatrique' : `${lecture.quiz.length} QCM`}
          </p>
          {lecture.quiz.length > 0 && lecture.moduleId !== PEDIATRIE_MODULE_ID && (
            <button
              type="button"
              className="btn ghost btn-sm"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', marginTop: '0.25rem' }}
              disabled={restartingAnswers}
              onClick={() => void restartAnswers()}
            >
              <RotateCcw size={15} aria-hidden="true" />
              {restartingAnswers ? 'Réinitialisation…' : 'Recommencer les QCM'}
            </button>
          )}
          {uploadedPdf && <>
            <p style={{ marginTop: '0.5rem' }}><a className="text-link" href={uploadedPdf.url} target="_blank" rel="noreferrer">Ouvrir le PDF source{uploadedPdf.name ? ` (${uploadedPdf.name})` : ''} ↗</a></p>
            <p className="muted" style={{ fontSize: '0.8rem' }}>Le PDF importé est conservé sur cet appareil et n’est pas inclus dans la synchronisation du cours.</p>
          </>}
          {lecture.pdfUrl && <p style={{ marginTop: '0.5rem' }}><a className="text-link" href={`${import.meta.env.BASE_URL}data/${lecture.pdfUrl}`} target="_blank" rel="noreferrer">Ouvrir le support PDF ↗</a></p>}
          {pdfError && <p className="notice error" role="alert">Impossible d’ouvrir le PDF importé : {pdfError}</p>}
        </section>

        <div className="section-tabs" role="tablist" aria-label="Contenu du cours">
          {sections.map(({ icon: Icon, ...item }) => (
            <button key={item.id} type="button" role="tab" aria-selected={section === item.id} className={section === item.id ? 'section-tab active' : 'section-tab'} onClick={() => selectSection(item.id)}>
              <Icon className="section-tab-icon" size={17} strokeWidth={1.9} aria-hidden="true" />
              <span className="section-tab-label">{item.label}</span>
              {(item.count || item.id === 'notes') && !(item.id === 'quiz' && lecture.moduleId === PEDIATRIE_MODULE_ID) && (
                <span className="section-tab-count">{item.count ? item.count(lecture) : lectureNotes.length}</span>
              )}
            </button>
          ))}
        </div>

        {section === 'overview' && (
          <div className="panel">
            <div className="overview-heading-row">
              <h2>Points clés</h2>
              {keysEditable && <button type="button" className="card-web-search-button" aria-label="Modifier les points clés" title="Modifier les points clés" onClick={() => { setKeysDraft(lecture.keys.join('\n')); setKeysError(''); setEditingKeys((open) => !open); }}><Pencil size={16} aria-hidden="true" /></button>}
              <CardSpeakButton text={overviewSpeech} label="le résumé du cours" />
            </div>
            {editingKeys ? <div className="card-note-editor card-add-editor">
              <label><span className="field-label">Un point clé par ligne</span><textarea value={keysDraft} onChange={(event) => setKeysDraft(event.target.value)} rows={Math.max(4, Math.min(12, lecture.keys.length + 2))} autoFocus /></label>
              {keysError && <p className="notice error" role="alert">{keysError}</p>}
              <div className="btn-row"><button type="button" className="btn btn-sm" onClick={() => void saveLectureKeys()} disabled={keysSaving}><Check size={15} /> {keysSaving ? 'Enregistrement…' : 'Enregistrer'}</button><button type="button" className="btn ghost btn-sm" onClick={() => setEditingKeys(false)} disabled={keysSaving}><X size={15} /> Annuler</button></div>
            </div> : lecture.keys.length ? <ol className="content-list">{lecture.keys.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ol> : <p className="muted">Aucun point clé disponible.</p>}
            <CardNoteControl relation={`keys:${lecture.id}`} label="Points clés du cours" />
            <h2 style={{ marginTop: '1.2rem' }}>Contrastes à retenir</h2>
            {lecture.contrasts.length ? <ul className="content-list">{lecture.contrasts.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul> : <p className="muted">Aucun contraste disponible.</p>}
          </div>
        )}

        {section === 'cards' && (
          <section aria-label="Flashcards du cours">
            <p className="muted section-intro">Révélez la réponse, puis choisissez une difficulté pour la planifier avec FSRS.</p>
            {keysEditable && <>
              <button type="button" className="course-delete" disabled={deletingLecture} onClick={() => void deleteGenerated()}>
                <Trash2 size={14} aria-hidden="true" />
                {deletingLecture ? 'Suppression…' : 'Supprimer et régénérer'}
              </button>
              {deleteError && <p className="notice error" role="alert">Impossible de supprimer le cours : {deleteError}</p>}
            </>}
            {lecture.cards.length === 0 && <>
              <p className="panel muted">Aucune carte dans ce cours. Ajoutez votre première carte avec le bouton de création.</p>
              <CardAddControl lectureId={lecture.id} label={lecture.name} />
            </>}
            {lecture.cards.length > 0 && <div className="cards-study-main">
                {(() => {
                  const card = lecture.cards[Math.min(activeCardIndex, lecture.cards.length - 1)];
                  return <article key={card.id} id="lecture-source-card" className="card lecture-flashcard" data-card-key={`${lecture.id}.${card.id}`}>
                    <div className="lecture-flashcard-topline">
                      <div className="lecture-flashcard-meta">
                        <p className="pill">{card.type === 'contrast' ? 'Contraste' : 'Carte'}{card.freq ? ' - ' + card.freq + ' examens' : ''}</p>
                        <span className="lecture-card-progress" role="progressbar" aria-label="Progression des cartes" aria-valuemin={0} aria-valuemax={lecture.cards.length} aria-valuenow={activeCardIndex + 1}>
                          <span className="lecture-card-progress-count">{activeCardIndex + 1}/{lecture.cards.length}</span>
                          <span className="lecture-card-progress-track">
                            <span style={{ width: ((activeCardIndex + 1) / lecture.cards.length) * 100 + '%' }} />
                          </span>
                        </span>
                      </div>
                      <div className="card-quick-actions">
                        <button
                          className="icon-button"
                          type="button"
                          aria-label={copiedCardId === card.id ? 'Question et réponse copiées' : 'Copier la question et la réponse'}
                          title={copiedCardId === card.id ? 'Copié' : 'Copier la question et la réponse'}
                          onClick={() => void copyCardText(card.id, card.q, card.a)}
                        >
                          {copiedCardId === card.id ? <Check size={17} aria-hidden="true" /> : <Clipboard size={17} aria-hidden="true" />}
                        </button>
                        <CardWebSearchButton lectureName={lecture.name} question={card.q} answer={card.a} />
                        <CardHighlightButton lectureId={lecture.id} cardId={card.id} />
                        <CardNoteControl relation={'card:' + lecture.id + '.' + card.id} label={'Carte ' + card.id} question={card.q} answer={card.a} />
                        <CardSpeakButton question={card.q} answer={card.a} />
                        <CardEditControl lectureId={lecture.id} card={card} label={lecture.name} />
                        <CardAddControl lectureId={lecture.id} label={lecture.name} />
                      </div>
                    </div>
                    <h3 className="question-text"><CardHighlightText lectureName={lecture.name} lectureId={lecture.id} cardId={card.id} text={card.q} /></h3>
                    {card.src && <p className="muted">Source : <CardHighlightText lectureName={lecture.name} lectureId={lecture.id} cardId={card.id} text={card.src} /></p>}
                    {!revealed[card.id] ? (
                      <button className="btn ghost" type="button" onClick={() => setRevealed((state) => ({ ...state, [card.id]: true }))}>Afficher la réponse</button>
                    ) : (
                      <div className="answer-block">
                        <p><CardHighlightText lectureName={lecture.name} lectureId={lecture.id} cardId={card.id} text={card.a} /></p>
                        {reviewed[card.id] ? <p className="notice success" role="status">Réponse planifiée dans vos révisions.</p> : (
                          <div className="rating-row" aria-label="Évaluer cette carte">
                            {([
                              ['Encore', Rating.Again, 'again'],
                              ['Difficile', Rating.Hard, 'hard'],
                              ['Bien', Rating.Good, 'good'],
                              ['Facile', Rating.Easy, 'easy'],
                            ] as const).map(([label, rating]) => <button key={label} type="button" className={'btn rating-' + label.toLowerCase()} onClick={() => void rateCard(card.id, rating)}>{label}</button>)}
                          </div>
                        )}
                      </div>
                    )}
                    <nav className="cards-study-navigation" aria-label="Navigation des cartes">
                      <button className="btn ghost" type="button" disabled={activeCardIndex === 0} onClick={() => goToCard(activeCardIndex - 1)}><ArrowLeft size={16} aria-hidden="true" /> Précédente</button>
                      <span>Carte {activeCardIndex + 1} sur {lecture.cards.length}</span>
                      <button className="btn" type="button" disabled={activeCardIndex === lecture.cards.length - 1} onClick={() => goToCard(activeCardIndex + 1)}>Suivante <ArrowRight size={16} aria-hidden="true" /></button>
                    </nav>
                  </article>;
                })()}
            </div>}
          </section>
        )}

        {section === 'quiz' && lecture.moduleId === PEDIATRIE_MODULE_ID && (
          <section className="panel" aria-label="Banque QCM de pédiatrie">
            <p className="eyebrow">Questions d’annales</p>
            <h2>QCM de pédiatrie</h2>
            <p className="muted">Entraînez-vous sur les questions réelles, classées par module, cours et ressource. Aucun QCM ni vrai/faux généré n’est utilisé ici.</p>
            <Link className="btn" to={getPediatrieQcmHref(lecture.subfolder, lecture.name)}>Ouvrir les QCM de {lecture.name}</Link>
          </section>
        )}

        {section === 'quiz' && lecture.moduleId !== PEDIATRIE_MODULE_ID && (
          <section aria-label="QCM du cours">
            <p className="muted section-intro">Sélectionnez toutes les propositions correctes, puis vérifiez votre réponse.</p>
            {lecture.quiz.length === 0 && <p className="panel muted">Aucun QCM disponible.</p>}
            <nav className="quiz-question-navigation" aria-label="Navigation des questions">
              {quizReviewQuestions.map((question, index) => {
                const result = quizResults[question.id];
                return <button key={question.id} type="button" className={`quiz-question-jump${result === true ? ' is-correct' : result === false ? ' is-incorrect' : ''}${quizReviewQuestions[activeQuizIndex]?.id === question.id ? ' is-active' : ''}`} aria-label={`Question ${index + 1}${result === true ? ', correcte' : result === false ? ', incorrecte' : ''}`} aria-current={quizReviewQuestions[activeQuizIndex]?.id === question.id ? 'step' : undefined} onClick={() => { setActiveQuizIndex(index); document.getElementById(`focus-${question.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>{index + 1}</button>;
              })}
            </nav>
            {quizReviewQuestions.map((question, index) => {
              const selected = selections[question.id] ?? [];
              const result = quizResults[question.id];
              const effectiveOptions = question.opts.map((option, optionIndex) => ({ ...option, ok: quizKeyOverrides[`${lecture.id}.${question.id}`]?.[optionIndex] ?? option.ok }));
              return (
                <article key={question.id} id={`focus-${question.id}`} className="card quiz-question" hidden={index !== activeQuizIndex}>
                  <div className="quiz-card-meta"><p className="eyebrow">Question {index + 1} / {lecture.quiz.length}{quizKeyOverrides[`${lecture.id}.${question.id}`] ? ' · modifié' : ''}</p>
                    <div className="quiz-card-meta-actions">
                      <QcmQuestionActions id={`${lecture.id}.${question.id}`} label={`Question ${index + 1}`} fullText={[question.q, ...effectiveOptions.map((option, optionIndex) => `${String.fromCharCode(65 + optionIndex)}. ${option.t}`)].join('\n')} options={effectiveOptions} onSaveKey={(updated) => {
                        const next = { ...quizKeyOverrides, [`${lecture.id}.${question.id}`]: updated.map((option) => option.ok) };
                        setQuizKeyOverrides(next);
                        try { localStorage.setItem('residanat:qcm-key-overrides:v1', JSON.stringify(next)); } catch { /* local storage may be unavailable */ }
                        setQuizResults((current) => { const clean = { ...current }; delete clean[question.id]; return clean; });
                      }} />
                      <CardNoteControl relation={`quiz:${lecture.id}.${question.id}`} label={`Question ${index + 1}`} question={question.q} answer={effectiveOptions.filter((option) => option.ok).map((option) => option.t).join('\n')} />
                    </div>
                  </div>
                  <QcmActionsGuide />
                  <h3 className="question-text">{question.q}</h3>
                  {renderQuizSources(question.cards)}
                  {question.src && <p className="muted">Source : {question.src}</p>}
                  <fieldset className="option-list" disabled={result !== undefined}>
                    <legend className="sr-only">Choix de réponse</legend>
                    {effectiveOptions.map((option, optionIndex) => {
                      const optionId = `${lecture.id}-${question.id}-${optionIndex}`;
                      const isSelected = selected.includes(String(optionIndex));
                      const optionClass = result !== undefined && option.ok ? 'option-correct' : result !== undefined && isSelected && !option.ok ? 'option-incorrect' : '';
                      return <label className={`option-row ${optionClass}`} key={optionIndex}>
                        <input type="checkbox" id={optionId} checked={selected.includes(String(optionIndex))} onChange={(event) => setSelections((state) => ({ ...state, [question.id]: event.target.checked ? [...selected, String(optionIndex)] : selected.filter((item) => item !== String(optionIndex)) }))} />
                        <span>{option.t}</span>
                        {result !== undefined && option.ok && <strong className="correct-mark" aria-label="Bonne réponse">✓</strong>}
                        {result !== undefined && isSelected && !option.ok && <strong className="incorrect-mark" aria-label="Réponse incorrecte">×</strong>}
                      </label>;
                    })}
                  </fieldset>
                  {result === undefined ? (
                    <button className="btn" type="button" disabled={!selected.length} onClick={() => void verifyQuiz(question.id, isCorrectSelection(effectiveOptions.flatMap((option, optionIndex) => option.ok ? [String(optionIndex)] : []), selected), selected)}>Vérifier</button>
                  ) : (
                    <p className={result ? 'notice success' : 'notice error'} role="status">{result ? 'Bonne réponse.' : 'Réponse incorrecte.'} {question.explain}</p>
                  )}
                  <nav className="cards-study-navigation" aria-label="Navigation des QCM">
                    <button className="btn ghost" type="button" disabled={index === 0} onClick={() => { setActiveQuizIndex(index - 1); document.getElementById(`focus-${quizReviewQuestions[index - 1]?.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}><ArrowLeft size={16} aria-hidden="true" /> Précédente</button>
                    <span>Question {index + 1} sur {quizReviewQuestions.length}</span>
                    <button className="btn" type="button" disabled={index === quizReviewQuestions.length - 1} onClick={() => { setActiveQuizIndex(index + 1); document.getElementById(`focus-${quizReviewQuestions[index + 1]?.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>Suivante <ArrowRight size={16} aria-hidden="true" /></button>
                  </nav>
                  {question.cards.length > 0 && <p className="muted linked-cards">Cartes liées : {question.cards.join(', ')}</p>}
                </article>
              );
            })}
            {quizSummary.isComplete && (
              <div className="quiz-summary-trigger">
                <button
                  type="button"
                  className="btn"
                  aria-expanded={quizSummaryOpen}
                  aria-controls={`quiz-summary-${lecture.id}`}
                  onClick={() => setQuizSummaryOpen((open) => !open)}
                >
                  {quizSummaryOpen ? 'Masquer le bilan des QCM' : 'Voir le bilan et les explications'}
                </button>
              </div>
            )}
            {quizSummaryOpen && quizSummary.isComplete && (
              <section className="panel quiz-summary" id={`quiz-summary-${lecture.id}`} aria-labelledby={`quiz-summary-title-${lecture.id}`}>
                <div className="section-heading">
                  <div>
                    <p className="eyebrow">QCM terminés</p>
                    <h2 id={`quiz-summary-title-${lecture.id}`}>Votre bilan</h2>
                  </div>
                </div>
                <div className="quiz-summary-stats" aria-label="Statistiques des QCM">
                  <article className="quiz-summary-stat">
                    <strong>{quizSummary.correct}<span> / {quizSummary.total}</span></strong>
                    <small>Bonnes réponses</small>
                  </article>
                  <article className="quiz-summary-stat">
                    <strong>{quizSummary.percentage}<span>%</span></strong>
                    <small>Score</small>
                  </article>
                  <button
                    className={quizIncorrectOnly ? 'quiz-summary-stat quiz-summary-filter is-active' : 'quiz-summary-stat quiz-summary-filter'}
                    type="button"
                    aria-pressed={quizIncorrectOnly}
                    disabled={quizSummary.total === quizSummary.correct && !quizIncorrectOnly}
                    onClick={toggleIncorrectQuizFilter}
                  >
                    <strong>{quizSummary.total - quizSummary.correct}</strong>
                    <small>{quizIncorrectOnly ? 'Afficher tout' : 'À revoir · réessayer'}</small>
                  </button>
                </div>
                <div className="quiz-summary-review">
                  {quizReviewQuestions.map((question) => {
                    const index = lecture.quiz.findIndex((item) => item.id === question.id);
                    const correct = quizResults[question.id] === true;
                    const retrying = quizIncorrectOnly && retryingQuizIds[question.id] === true;
                    const selected = selections[question.id] ?? [];
                    const correctOptions = question.opts.flatMap((option, optionIndex) => option.ok ? [String(optionIndex)] : []);
                    return (
                      <article key={question.id} className={correct ? 'quiz-review-item is-correct' : 'quiz-review-item is-incorrect'}>
                        <div className="quiz-review-heading">
                          <p className="eyebrow">Question {index + 1}</p>
                          <span className="quiz-review-status">{correct ? 'Correcte' : 'À revoir'}</span>
                        </div>
                        <h3 className="question-text">{question.q}</h3>
                        {renderQuizSources(question.cards)}
                        {retrying ? (
                          <>
                            <fieldset className="option-list quiz-retry-options">
                              <legend className="sr-only">Choisissez à nouveau les bonnes propositions</legend>
                              {question.opts.map((option, optionIndex) => {
                                const optionId = `${lecture.id}-${question.id}-retry-${optionIndex}`;
                                const value = String(optionIndex);
                                return (
                                  <label className="option-row" key={optionIndex} htmlFor={optionId}>
                                    <input
                                      id={optionId}
                                      type="checkbox"
                                      checked={selected.includes(value)}
                                      onChange={(event) => setSelections((state) => ({
                                        ...state,
                                        [question.id]: event.target.checked
                                          ? [...selected, value]
                                          : selected.filter((item) => item !== value),
                                      }))}
                                    />
                                    <span>{option.t}</span>
                                  </label>
                                );
                              })}
                            </fieldset>
                            <button
                              className="btn"
                              type="button"
                              disabled={!selected.length}
                              onClick={() => void verifyQuiz(question.id, isCorrectSelection(correctOptions, selected), selected)}
                            >
                              Vérifier ma réponse
                            </button>
                          </>
                        ) : (
                          <>
                            <ul className="quiz-review-options">
                              {question.opts.map((option, optionIndex) => {
                                const wasSelected = selected.includes(String(optionIndex));
                                const optionClass = option.ok
                                  ? 'option-row option-correct'
                                  : wasSelected ? 'option-row option-incorrect' : 'option-row';
                                return (
                                  <li key={optionIndex} className={optionClass}>
                                    <span>{option.t}</span>
                                    {option.ok && <strong>Bonne réponse</strong>}
                                    {!option.ok && wasSelected && <strong>Votre choix</strong>}
                                  </li>
                                );
                              })}
                            </ul>
                            <p className={correct ? 'notice success quiz-review-explanation' : 'notice error quiz-review-explanation'}>
                              <strong>{correct ? 'Explication' : 'Correction'}</strong>
                              {' '}{question.explain || 'Aucune explication détaillée n’est disponible pour cette question.'}
                            </p>
                          </>
                        )}
                      </article>
                    );
                  })}
                  {quizIncorrectOnly && quizReviewQuestions.length === 0 && (
                    <p className="notice success" role="status">Toutes les questions à revoir ont été corrigées. Bravo !</p>
                  )}
                </div>
              </section>
            )}
          </section>
        )}

        {section === 'notes' && (
          <section className="panel notes-library" aria-label="Notes de la leçon">
            <div className="notes-library-heading">
              <div><p className="eyebrow">{lecture.name}</p><h2>Notes de cette leçon</h2></div>
              <div className="btn-row">
                <span className="pill">{lectureNotes.length} note{lectureNotes.length === 1 ? '' : 's'}</span>
                <Link className="btn btn-sm" to={`/notes?${new URLSearchParams({ rel: `keys:${lecture.id}` }).toString()}`}>Ajouter une note</Link>
              </div>
            </div>
            {(notesError || legacyNotesError) && <p className="notice error" role="alert">{notesError || legacyNotesError}</p>}
            {notesLoading && <p className="muted" role="status">Chargement des notes…</p>}
            {!notesLoading && lectureNotes.length === 0 && <p className="muted">Aucune note pour cette leçon. Ajoutez-en une ici ou depuis une carte, une question de QCM ou une affirmation vrai/faux.</p>}
            {lectureNotes.map(({ key, note, legacy }) => {
              const relationType = note.rel.split(':', 1)[0];
              const relationSubject = note.rel.slice(note.rel.indexOf(':') + 1);
              const itemId = relationSubject.slice(lecture.id.length).replace(/^\./, '');
              const relationLabel = relationType === 'keys' ? 'Résumé' : relationType === 'card' ? `Carte${itemId ? ` · ${itemId}` : ''}` : relationType === 'quiz' ? `QCM${itemId ? ` · ${itemId}` : ''}` : relationType === 'vf' ? `Vrai / faux${itemId ? ` · ${itemId}` : ''}` : 'Note';
              const safeLink = note.link ? getHttpLink(note.link) : '';
              return (
                <article key={key} className="card note-card">
                  <div className="question-meta">
                    <span className="pill">{legacy ? `Ancienne note · ${relationLabel}` : relationLabel}</span>
                    <span className="muted">{'updated' in note ? new Date(note.updated).toLocaleDateString('fr-FR') : note.timestamp ? new Date(note.timestamp).toLocaleDateString('fr-FR') : 'Date inconnue'}</span>
                  </div>
                  {note.text && <p className="note-text">{note.text}</p>}
                  {safeLink && (isPhotoLink(safeLink)
                    ? <PhotoLinkPreview url={safeLink} />
                    : <a className="text-link" href={safeLink} target="_blank" rel="noreferrer">{note.link}</a>)}
                  {note.image && (!legacy || note.image !== '[idb]') && <NoteImage image={note.image} imagePath={'imagePath' in note ? note.imagePath : undefined} className="note-image" alt="Image jointe à la note" />}
                  {'audio' in note && note.audio && <NoteAudioPlayer audio={note.audio} audioPath={note.audioPath} duration={note.audioDuration} />}
                  {'videos' in note && note.videos?.length ? <NoteVideoList videos={note.videos} noteKey={`lecture-${note.syncId ?? note.id ?? key}`} /> : null}
                  {'memo' in note && note.memo && <NoteMemo memo={note.memo} />}
                  {legacy && note.image === '[idb]' && <p className="muted">Image conservée dans le stockage source historique.</p>}
                  <div className="btn-row">
                    <Link className="btn ghost btn-sm" to={`/notes?${new URLSearchParams({ rel: note.rel }).toString()}`}>Ouvrir dans le carnet</Link>
                  </div>
                </article>
              );
            })}
          </section>
        )}
        {error && <p className="notice error" role="alert">{error}</p>}
      </main>
    </>
  );
}
