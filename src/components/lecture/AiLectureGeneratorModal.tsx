import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  BrainCircuit,
  Upload,
  FileText,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Key,
  BookOpen,
  Layers3,
  ListChecks,
  Save,
  Download,
  ExternalLink,
} from 'lucide-react';
import { extractTextFromPdf } from '../../lib/pdfExtractor';
import { generateLecture, type GenerateLectureInput } from '../../lib/aiLectureGenerator';
import { db } from '../../db/db';
import { queueSyncChange } from '../../lib/syncEvents';
import { createGeneratedLectureId } from '../../lib/lectureIds';
import { useLectureStore } from '../../stores/lectureStore';
import type { Lecture } from '../../lib/schema';
import { useNavigate } from 'react-router-dom';
import { getPediatrieQcmHref } from '../../data/pediatrieQcm';
import { PEDIATRIE_MODULE_ID } from '../../data/pediatrieTracker';

interface AiLectureGeneratorModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialModuleId?: string;
  initialName?: string;
  initialSubfolder?: string;
}

type TabType = 'overview' | 'cards' | 'quiz' | 'vf';

export const AiLectureGeneratorModal: React.FC<AiLectureGeneratorModalProps> = ({
  isOpen,
  onClose,
  initialModuleId,
  initialName,
  initialSubfolder,
}) => {
  const navigate = useNavigate();
  const loadLectures = useLectureStore((state) => state.loadLectures);

  // Form State
  const [modules, setModules] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedModuleId, setSelectedModuleId] = useState<string | null>(initialModuleId ?? null);
  const [selectedSubfolder, setSelectedSubfolder] = useState(initialSubfolder ?? '');
  const [customLecture, setCustomLecture] = useState(false);
  const [customName, setCustomName] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [generatedPdfFile, setGeneratedPdfFile] = useState<File | null>(null);
  const [manualText, setManualText] = useState('');
  const [useManualText, setUseManualText] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [isMcqFocused, setIsMcqFocused] = useState(true);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [apiKey, setApiKey] = useState('');
  const [saveKey, setSaveKey] = useState(true);
  const [model, setModel] = useState('openai/gpt-oss-120b');

  // Execution State
  const [loading, setLoading] = useState(false);
  const [stepMessage, setStepMessage] = useState('');
  const [activeStep, setActiveStep] = useState<1 | 2 | 3>(1);
  const [error, setError] = useState<string | null>(null);
  const [generatedLecture, setGeneratedLecture] = useState<Lecture | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [qcmQuestionCount, setQcmQuestionCount] = useState<number | null>(null);
  const [previewTab, setPreviewTab] = useState<TabType>('overview');
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [resumeNotice, setResumeNotice] = useState<{ id: string; next: number; total: number } | null>(null);

  // Load the saved Groq API key when the modal opens.
  useEffect(() => {
    setApiKey(localStorage.getItem('sa_groq_api_key') || '');
  }, []);

  useEffect(() => {
    if (!isOpen || selectedModuleId !== PEDIATRIE_MODULE_ID || !customName.trim()) { setResumeNotice(null); return; }
    const key = `lecture-resume-id:${selectedModuleId}:${customName.trim().toLocaleLowerCase('fr')}`;
    const id = localStorage.getItem(key);
    if (!id) { setResumeNotice(null); return; }
    try {
      const saved = JSON.parse(localStorage.getItem(`lecture-progress:v2:${id}`) || 'null');
      setResumeNotice(saved ? { id, next: Math.min(saved.index + 1, saved.parts.length), total: saved.parts.length } : null);
    } catch { setResumeNotice(null); }
  }, [isOpen, selectedModuleId, customName]);

  // Keep the requested destination in sync when reopened from a library section.
  useEffect(() => {
    if (!isOpen) return;
    setSelectedModuleId(initialModuleId ?? null);
    setSelectedSubfolder(initialSubfolder ?? '');
    setCustomName(initialName ?? '');
    setCustomLecture(false);
    const refreshModules = () => {
      void db.modules.toArray().then(setModules).catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : String(reason));
      });
    };
    refreshModules();
    window.addEventListener('residanat:modules-updated', refreshModules);
    return () => window.removeEventListener('residanat:modules-updated', refreshModules);
  }, [initialModuleId, initialName, initialSubfolder, isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const changedBackground: Array<{ element: HTMLElement; inert: boolean; ariaHidden: string | null }> = [];
    let ancestor: HTMLElement | null = modalRef.current;

    while (ancestor?.parentElement) {
      const parent = ancestor.parentElement;
      Array.from(parent.children).forEach((sibling) => {
        if (sibling instanceof HTMLElement && !sibling.contains(modalRef.current)) {
          changedBackground.push({
            element: sibling,
            inert: sibling.inert,
            ariaHidden: sibling.getAttribute('aria-hidden'),
          });
          sibling.inert = true;
          sibling.setAttribute('aria-hidden', 'true');
        }
      });
      ancestor = parent;
    }

    const bodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();

    const handleDialogKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }

      if (event.key !== 'Tab' || !modalRef.current) return;
      const focusable = Array.from(
        modalRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.getClientRects().length > 0);

      if (!focusable.length) {
        event.preventDefault();
        modalRef.current.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (!modalRef.current.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && (active === first || active === modalRef.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleDialogKeyDown, true);
    return () => {
      document.removeEventListener('keydown', handleDialogKeyDown, true);
      changedBackground.forEach(({ element, inert, ariaHidden }) => {
        element.inert = inert;
        if (ariaHidden === null) element.removeAttribute('aria-hidden');
        else element.setAttribute('aria-hidden', ariaHidden);
      });
      document.body.style.overflow = bodyOverflow;
      if (previouslyFocused?.isConnected) previouslyFocused.focus();
    };
  }, [isOpen]);

  const isPediatrieTarget = selectedModuleId === PEDIATRIE_MODULE_ID;
  if (!isOpen) return null;


  const acceptPdfFile = (file: File | undefined | null) => {
    if (!file) return;
    const looksLikePdf =
      file.type === 'application/pdf' ||
      file.type === 'application/x-pdf' ||
      file.name.toLowerCase().endsWith('.pdf');
    if (!looksLikePdf) {
      setSelectedFile(null);
      setError('Ce fichier n’est pas un PDF. Choisissez un fichier .pdf, ou collez le texte du cours / QCM.');
      return;
    }
    setSelectedFile(file);
    setUseManualText(false);
    setError(null);
    setIsDraggingFile(false);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    acceptPdfFile(file);
    // Reset after the event so the same PDF can be chosen again, without
    // clearing the File object captured above.
    window.setTimeout(() => {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }, 0);
  };

  const eventHasFiles = (event: React.DragEvent) =>
    Array.from(event.dataTransfer.types).includes('Files');

  const handleGenerate = async () => {
    setError(null);
    setWarnings([]);
    setGeneratedLecture(null);
    setGeneratedPdfFile(null);
    setQcmQuestionCount(null);
    setSaveSuccess(false);

    const pastedText = manualText.trim();
    const usesPediatrieQcmBank = isPediatrieTarget;
    if (!usesPediatrieQcmBank && !selectedFile && !pastedText) {
      setError('Veuillez sélectionner un fichier PDF ou coller le texte de votre cours / QCM.');
      return;
    }

    if (!apiKey.trim()) {
      setError('Veuillez saisir votre clé API Groq.');
      return;
    }
    const resolvedName = customName.trim();
    if (!resolvedName) {
      setError('Saisissez un titre pour ce cours.');
      return;
    }

    if (saveKey) {
      localStorage.setItem('sa_groq_api_key', apiKey.trim());
    }

    let generationResumeId: string | null = null;
    try {
      setLoading(true);
      setActiveStep(1);
      setStepMessage('Préparation du document…');

      // Step 1: Extract text
      let textContent = '';
      const preferPastedText = !usesPediatrieQcmBank && (useManualText || !selectedFile) && pastedText.length > 0;
      if (usesPediatrieQcmBank) {
        setStepMessage('Chargement de la banque QCM de pédiatrie…');
      } else if (preferPastedText) {
        textContent = pastedText;
        setStepMessage('Texte récupéré avec succès...');
      } else if (selectedFile) {
        setStepMessage(`Extraction du texte du PDF "${selectedFile.name}"...`);
        const extracted = await extractTextFromPdf(selectedFile);
        textContent = extracted.text;
        setStepMessage(`${extracted.pages} pages extraites (${extracted.chars.toLocaleString('fr-FR')} car.). Analyse IA en cours...`);
      }

      setActiveStep(2);
      setStepMessage(`Génération avec Groq (${model})...`);

      const resumeKey = `lecture-resume-id:${selectedModuleId}:${resolvedName.toLocaleLowerCase('fr')}`;
      const id = usesPediatrieQcmBank ? (localStorage.getItem(resumeKey) || createGeneratedLectureId()) : createGeneratedLectureId();
      generationResumeId = usesPediatrieQcmBank ? id : null;
      if (usesPediatrieQcmBank) localStorage.setItem(resumeKey, id);
      const input: GenerateLectureInput = {
        text: textContent,
        id,
        name: resolvedName,
        qcmTopic: selectedSubfolder,
        usePediatrieQcmBank: usesPediatrieQcmBank,
      };

      const result = await generateLecture(input, {
        provider: 'groq',
        apiKey: apiKey.trim(),
        model,
        isMcqFocused: input.usePediatrieQcmBank ? false : isMcqFocused,
        onProgress: setStepMessage,
      });

      setPreviewTab('overview');
      setGeneratedLecture({
        ...result.lecture,
        id: input.id,
        moduleId: selectedModuleId,
        ...(selectedSubfolder ? { subfolder: selectedSubfolder } : {}),
      });
      setStepMessage(result.resumedFromSavedParts
        ? 'Génération terminée avec succès — reprise à partir des passages enregistrés.'
        : 'Génération terminée avec succès — démarrée depuis le début.');
      if (usesPediatrieQcmBank) {
        localStorage.removeItem(resumeKey);
        localStorage.removeItem(`lecture-progress:v2:${id}`);
        setResumeNotice(null);
      }
      setGeneratedPdfFile(preferPastedText || usesPediatrieQcmBank ? null : selectedFile);
      setWarnings(result.warnings);
      setQcmQuestionCount(result.qcmQuestionsIncluded ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      if (generationResumeId) {
        try {
          const saved = JSON.parse(localStorage.getItem(`lecture-progress:v2:${generationResumeId}`) || 'null');
          setResumeNotice(saved ? { id: generationResumeId, next: Math.min(saved.index + 1, saved.parts.length), total: saved.parts.length } : null);
        } catch { setResumeNotice(null); }
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSaveToApp = async () => {
    if (!generatedLecture) return;

    try {
      setLoading(true);
      const id = generatedLecture.id;
      const updatedAt = Date.now();
      const existing = await db.userLectures.get(id);
      const imported = {
        id,
        name: generatedLecture.name,
        content: generatedLecture,
        updatedAt,
        ...(generatedPdfFile
          ? { pdfBlob: generatedPdfFile, pdfName: generatedPdfFile.name }
          : existing?.pdfBlob
            ? { pdfBlob: existing.pdfBlob, pdfName: existing.pdfName }
            : {}),
      };

      // 1. Save to local Dexie
      await db.userLectures.put(imported);

      // 2. Queue sync change for Supabase
      await queueSyncChange('lectures', id, 'upsert', {
        id,
        name: imported.name,
        content: generatedLecture,
        updated_at: new Date(updatedAt).toISOString(),
        deleted_at: null,
      });

      // 3. Refresh store
      await loadLectures();
      setSaveSuccess(true);

      // Navigate to the lecture after small delay
      setTimeout(() => {
        onClose();
        navigate(`/lecture/${id}`);
      }, 700);
    } catch (err) {
      setError(`Erreur lors de l'enregistrement : ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoading(false);
    }
  };

  const handleDownloadJson = () => {
    if (!generatedLecture) return;
    const blob = new Blob([JSON.stringify(generatedLecture, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${generatedLecture.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="modal-backdrop ai-lecture-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-lecture-modal-title"
      onDragOver={(event) => {
        if (eventHasFiles(event)) event.preventDefault();
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.files?.length) return;
        event.preventDefault();
        acceptPdfFile(event.dataTransfer.files[0]);
      }}
    >
      <div className="panel ai-lecture-modal" ref={modalRef} tabIndex={-1}>
        {/* Header */}
        <div className="ai-lecture-header">
          <div className="ai-lecture-heading">
            <span className="ai-lecture-mark" aria-hidden="true"><BrainCircuit size={22} /></span>
            <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
              <span className="pill ai-lecture-kicker" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                IA MÉDICALE · STUDIO DE RÉVISION
              </span>
            </div>
            <h1 id="ai-lecture-modal-title" className="ai-lecture-title">Générateur de cours interactif</h1>
            <p className="muted" style={{ margin: 0, fontSize: '0.9rem' }}>
              {isPediatrieTarget
                ? 'En pédiatrie, l’IA prépare les points clés et les cartes ; entraînez-vous sur la banque de QCM réels.'
                : 'Transformez n’importe quel PDF en fiches mémo, QCM et vrai/faux interactifs.'}
            </p>
            </div>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className="btn ghost btn-sm ai-lecture-close"
            onClick={onClose}
            aria-label="Fermer"
          >
            <X size={20} />
          </button>
        </div>

        {/* Generated Preview Mode */}
        {generatedLecture ? (
          <div>
            <div className="notice success" style={{ marginBottom: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <CheckCircle2 size={24} style={{ color: 'var(--green)' }} />
              <div>
                <strong>Cours interactif généré avec succès !</strong>
                <p style={{ margin: '0.2rem 0 0', fontSize: '0.85rem' }}>
                  {generatedLecture.cards.length} cartes de révision
                  {generatedLecture.moduleId === PEDIATRIE_MODULE_ID
                    ? ' · points clés orientés vers la banque QCM pédiatrique'
                    : ` · ${generatedLecture.quiz.length} QCM · ${generatedLecture.vf.length} Vrai / Faux`}
                </p>
                {qcmQuestionCount !== null && <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem' }}>
                  {generatedLecture.moduleId === PEDIATRIE_MODULE_ID
                    ? `${qcmQuestionCount} QCM réels correspondants utilisés pour orienter les points clés et les cartes`
                    : `${qcmQuestionCount} QCM corrigés récupérés dans la banque pour cette génération`}
                </p>}
              </div>
            </div>

            {warnings.length > 0 && (
              <div className="notice warning" style={{ marginBottom: '1rem', fontSize: '0.85rem' }}>
                {warnings.map((w, i) => (
                  <p key={i} style={{ margin: 0 }}>⚠️ {w}</p>
                ))}
              </div>
            )}

            {/* Preview Tabs */}
            <div className="section-tabs" style={{ marginBottom: '1rem' }}>
              <button
                type="button"
                className={previewTab === 'overview' ? 'section-tab active' : 'section-tab'}
                onClick={() => setPreviewTab('overview')}
              >
                <BookOpen size={16} /> Résumé ({generatedLecture.keys.length} clés)
              </button>
              <button
                type="button"
                className={previewTab === 'cards' ? 'section-tab active' : 'section-tab'}
                onClick={() => setPreviewTab('cards')}
              >
                <Layers3 size={16} /> Cartes ({generatedLecture.cards.length})
              </button>
              {generatedLecture.moduleId !== PEDIATRIE_MODULE_ID && <button
                type="button"
                className={previewTab === 'quiz' ? 'section-tab active' : 'section-tab'}
                onClick={() => setPreviewTab('quiz')}
              >
                <ListChecks size={16} /> QCM ({generatedLecture.quiz.length})
              </button>}
              {generatedLecture.moduleId !== PEDIATRIE_MODULE_ID && <button
                type="button"
                className={previewTab === 'vf' ? 'section-tab active' : 'section-tab'}
                onClick={() => setPreviewTab('vf')}
              >
                <CheckCircle2 size={16} /> Vrai / Faux ({generatedLecture.vf.length})
              </button>}
              {generatedLecture.moduleId === PEDIATRIE_MODULE_ID && (
                <button
                  type="button"
                  className="section-tab"
                  onClick={() => navigate(getPediatrieQcmHref(generatedLecture.subfolder, generatedLecture.name))}
                >
                  <ListChecks size={16} /> Banque QCM
                </button>
              )}
            </div>

            {/* Preview Tab Content */}
            <div className="ai-lecture-preview">
              {previewTab === 'overview' && (
                <div>
                  <h3 style={{ fontSize: '1rem', marginTop: 0 }}>Points clés essentiels</h3>
                  <ul className="content-list" style={{ paddingLeft: '1.25rem' }}>
                    {generatedLecture.keys.map((k, i) => (
                      <li key={i}>{k}</li>
                    ))}
                  </ul>
                  {generatedLecture.contrasts.length > 0 && (
                    <>
                      <h3 style={{ fontSize: '1rem', marginTop: '1rem' }}>Pièges & Diagnostics différentiels</h3>
                      <ul className="content-list" style={{ paddingLeft: '1.25rem' }}>
                        {generatedLecture.contrasts.map((c, i) => (
                          <li key={i}>{c}</li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              )}

              {previewTab === 'cards' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  {generatedLecture.cards.map((card) => (
                    <div key={card.id} className="card" style={{ padding: '0.85rem' }}>
                      <p className="pill" style={{ display: 'inline-block', fontSize: '0.75rem' }}>{card.id}</p>
                      <strong style={{ display: 'block', margin: '0.35rem 0' }}>{card.q}</strong>
                      <p style={{ margin: 0, color: 'var(--text-secondary)' }}>{card.a}</p>
                      {card.src && <span style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>Source : {card.src}</span>}
                    </div>
                  ))}
                </div>
              )}

              {previewTab === 'quiz' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                  {generatedLecture.quiz.map((q, idx) => (
                    <div key={q.id} className="card" style={{ padding: '0.85rem' }}>
                      <p className="eyebrow" style={{ margin: 0 }}>Question {idx + 1}</p>
                      <h4 style={{ margin: '0.25rem 0 0.5rem', fontSize: '0.95rem' }}>{q.q}</h4>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', marginBottom: '0.5rem' }}>
                        {q.opts.map((opt, oIdx) => (
                          <div
                            key={oIdx}
                            style={{
                              padding: '0.4rem 0.6rem',
                              borderRadius: '6px',
                              fontSize: '0.85rem',
                              backgroundColor: opt.ok ? 'var(--green-soft)' : 'var(--card2)',
                              border: opt.ok ? '1px solid var(--green)' : '1px solid var(--border)',
                              display: 'flex',
                              justifyContent: 'space-between',
                            }}
                          >
                            <span>{opt.t}</span>
                            {opt.ok && <strong style={{ color: '#10b981' }}>✓ Correcte</strong>}
                          </div>
                        ))}
                      </div>
                      {q.explain && <p className="notice" style={{ margin: 0, fontSize: '0.8rem' }}>{q.explain}</p>}
                    </div>
                  ))}
                </div>
              )}

              {previewTab === 'vf' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  {generatedLecture.vf.map((v, idx) => (
                    <div key={v.id} className="card" style={{ padding: '0.85rem' }}>
                      <p className="eyebrow" style={{ margin: 0 }}>Item {idx + 1}</p>
                      <h4 style={{ margin: '0.25rem 0', fontSize: '0.95rem' }}>{v.s}</h4>
                      <span className={`pill ${v.a ? 'pill-success' : 'pill-danger'}`} style={{ fontSize: '0.75rem' }}>
                        {v.a ? 'VRAI' : 'FAUX'}
                      </span>
                      {v.w && <p style={{ fontSize: '0.85rem', margin: '0.4rem 0 0', color: 'var(--text-secondary)' }}>{v.w}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Actions for generated lecture */}
            <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
              <button type="button" className="btn ghost" onClick={() => setGeneratedLecture(null)}>
                ← Recommencer
              </button>
              <button type="button" className="btn secondary" onClick={handleDownloadJson}>
                <Download size={16} /> Télécharger le JSON
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={handleSaveToApp}
                disabled={loading || saveSuccess}
              >
                {loading ? <Loader2 size={16} className="spin" /> : <Save size={16} />}
                {saveSuccess ? 'Enregistré ! Ouverture...' : 'Ajouter à mes cours & Ouvrir'}
              </button>
            </div>
          </div>
        ) : (
          /* Input / Configuration Form */
          <div>
            {error && (
              <div className="notice error" style={{ marginBottom: '1.25rem' }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem' }}>
                  <AlertCircle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
                  <div>
                    <span style={{ fontWeight: 600 }}>Erreur :</span>
                    <p style={{ margin: '0.25rem 0 0', fontSize: '0.85rem' }}>{error}</p>
                  </div>
                </div>
              </div>
            )}

            {/* Groq provider information */}
            <div className="ai-lecture-provider">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                <span className="field-label" style={{ margin: 0 }}>Fournisseur d’IA : Groq</span>
                <a
                  href="https://console.groq.com/keys"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ fontSize: '0.8rem', color: 'var(--green)', display: 'inline-flex', alignItems: 'center', gap: '0.25rem', textDecoration: 'none', fontWeight: 600 }}
                >
                  Clé gratuite Groq instantanée <ExternalLink size={12} />
                </a>
              </div>
              <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--green)' }}>
                {isPediatrieTarget
                  ? 'Les QCM réels du chapitre sélectionné servent de source ; les réponses restent limitées aux notions présentes dans la banque.'
                  : 'Le quota gratuit limite chaque requête à 8 000 jetons, réponse comprise : un PDF long est envoyé en plusieurs parties.'}
              </p>
            </div>

            {/* Status / Loading Stepper */}
            {loading && (
              <div className="ai-lecture-progress" role="status" aria-live="polite" aria-busy="true">
                <div className="ai-lecture-progress-heading">
                  <span className="ai-lecture-progress-icon"><Loader2 size={18} className="spin" /></span>
                  <div>
                    <strong>
                      {activeStep}/3 · {activeStep === 1
                        ? isPediatrieTarget ? 'Chargement de la banque QCM…' : 'Lecture du document…'
                        : 'Analyse avec Groq…'}
                    </strong>
                    <p>{stepMessage}</p>
                  </div>
                </div>
                <ol className="ai-lecture-steps" aria-label="Étapes de génération">
                  {['Lecture du document', 'Analyse par l’IA', 'Création du cours'].map((label, index) => {
                    const step = (index + 1) as 1 | 2 | 3;
                    const state = step < activeStep ? 'complete' : step === activeStep ? 'active' : 'upcoming';
                    return (
                      <li key={label} className={`ai-lecture-step is-${state}`} aria-current={step === activeStep ? 'step' : undefined}>
                        <span className="ai-lecture-step-number">{step < activeStep ? <CheckCircle2 size={15} /> : step}</span>
                        <span>{label}</span>
                      </li>
                    );
                  })}
                </ol>
              </div>
            )}

            <div className="ai-lecture-fields ai-lecture-fields--two">
              <div>
                <label className="field-label" htmlFor="ai-module-select">Enregistrer dans</label>
                <select
                  id="ai-module-select"
                  value={customLecture ? '__custom' : selectedModuleId ?? ''}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (value === '__custom') {
                      setCustomLecture(true);
                      setSelectedModuleId(null);
                      setSelectedSubfolder('');
                      return;
                    }
                    setCustomLecture(false);
                    const moduleId = value || null;
                    setSelectedModuleId(moduleId);
                    setSelectedSubfolder(moduleId === initialModuleId ? initialSubfolder ?? '' : '');
                  }}
                  style={{ width: '100%', padding: '0.55rem', borderRadius: '8px' }}
                >
                  <option value="">Sans module</option>
                  {modules.map((module) => <option key={module.id} value={module.id}>{module.name}</option>)}
                  <option value="__custom">✏️ Cours libre — hors liste</option>
                </select>
              </div>

              {/* Custom Title */}
              <div>
                <label className="field-label" htmlFor="ai-title-input">
                  {customLecture ? 'Nom du cours / leçon' : 'Titre du cours'}
                </label>
                <input
                  id="ai-title-input"
                  type="text"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder={customLecture
                    ? 'Ex : Syndrome du canal carpien, analyse d\'images…'
                    : isPediatrieTarget ? 'Ex : Infection néonatale' : 'Ex : Boiterie chez l’enfant (QCM)'}
                  style={{ width: '100%', padding: '0.55rem', borderRadius: '8px' }}
                />
                {customLecture && (
                  <p className="muted" style={{ fontSize: '0.78rem', margin: '0.35rem 0 0' }}>
                    Cours hors programme : la banque QCM cherchera les chapitres d'annales correspondant au titre pour guider la génération.
                  </p>
                )}
              </div>
            </div>

            {/* Document Source: PDF or Text */}
            {isPediatrieTarget ? (
              <div className="ai-lecture-source">
                <span className="field-label">Source du cours</span>
                <p className="muted" style={{ margin: '0.4rem 0 0', fontSize: '0.85rem' }}>
                  Les cartes seront générées à partir des QCM réels de la banque intégrée pour ce chapitre. Aucun PDF ni texte à fournir.
                </p>
              </div>
            ) : (
            <div className="ai-lecture-source">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                <span className="field-label" style={{ margin: 0 }}>Source du document</span>
                <button
                  type="button"
                  className="btn ghost btn-sm"
                  aria-pressed={useManualText}
                  style={{ fontSize: '0.8rem', padding: '0.2rem 0.5rem' }}
                  onClick={() => setUseManualText(!useManualText)}
                >
                  {useManualText ? 'Basculer vers upload PDF' : 'Coller du texte à la place'}
                </button>
              </div>

              {useManualText ? (
                <div>
                  <textarea
                    rows={6}
                    value={manualText}
                    onChange={(e) => {
                      setManualText(e.target.value);
                      if (e.target.value.trim()) setError(null);
                    }}
                    placeholder="Collez ici les QCM, corrigés ou le texte du cours..."
                    style={{ width: '100%', padding: '0.75rem', borderRadius: '8px', fontSize: '0.85rem' }}
                  />
                  {selectedFile && (
                    <p className="muted" style={{ fontSize: '0.78rem', margin: '0.4rem 0 0' }}>
                      PDF déjà choisi : {selectedFile.name}. Le texte collé sera utilisé en priorité.
                    </p>
                  )}
                </div>
              ) : (
                <div
                  className={`ai-lecture-dropzone${selectedFile ? ' has-file' : ''}${isDraggingFile ? ' is-dragging' : ''}`}
                  onDragEnter={(event) => {
                    if (eventHasFiles(event)) setIsDraggingFile(true);
                  }}
                  onDragOver={(event) => {
                    if (!eventHasFiles(event)) return;
                    event.preventDefault();
                    setIsDraggingFile(true);
                  }}
                  onDragLeave={(event) => {
                    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
                    setIsDraggingFile(false);
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    setIsDraggingFile(false);
                    acceptPdfFile(event.dataTransfer.files?.[0]);
                  }}
                >
                  <input
                    ref={fileInputRef}
                    id="ai-pdf-input"
                    type="file"
                    accept=".pdf,application/pdf"
                    aria-label="Sélectionner un fichier PDF"
                    onChange={handleFileChange}
                    style={{
                      position: 'absolute',
                      inset: 0,
                      width: '100%',
                      height: '100%',
                      opacity: 0,
                      cursor: 'pointer',
                      fontSize: 0,
                    }}
                  />
                  {selectedFile ? (
                    <div style={{ pointerEvents: 'none' }}>
                      <FileText size={36} style={{ color: 'var(--green)', margin: '0 auto 0.5rem' }} />
                      <p style={{ fontWeight: 600, margin: '0 0 0.25rem' }}>{selectedFile.name}</p>
                      <p className="muted" style={{ fontSize: '0.8rem', margin: 0 }}>
                        {(selectedFile.size / 1024 / 1024).toFixed(2)} Mo · Cliquez ou déposez un autre PDF pour changer
                      </p>
                    </div>
                  ) : (
                    <div style={{ pointerEvents: 'none' }}>
                      <Upload size={36} style={{ color: isDraggingFile ? 'var(--green)' : 'var(--muted)', margin: '0 auto 0.5rem' }} />
                      <p style={{ fontWeight: 600, margin: '0 0 0.25rem' }}>
                        {isDraggingFile ? 'Relâchez pour importer ce PDF' : 'Cliquez ou déposez votre PDF ici'}
                      </p>
                      <p className="muted" style={{ fontSize: '0.8rem', margin: 0 }}>
                        Fichier PDF de QCM ou de cours (ex : Boiterie chez l'enfant)
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
            )}

            {/* Mode & AI Key Config */}
            <div className="ai-lecture-fields ai-lecture-fields--two">
              <div>
                <label className="field-label" htmlFor="ai-key-input" style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Key size={14} /> Clé API Groq
                </label>
                <input
                  id="ai-key-input"
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="gsk_..."
                  style={{ width: '100%', padding: '0.55rem', borderRadius: '8px', fontSize: '0.85rem' }}
                />
                <label
                  className="ai-lecture-option"
                  style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.78rem', marginTop: '0.35rem', color: 'var(--text-secondary)' }}
                >
                  <input type="checkbox" checked={saveKey} onChange={(e) => setSaveKey(e.target.checked)} />
                  Mémoriser la clé dans ce navigateur
                </label>
              </div>

              <div>
                <label className="field-label" htmlFor="ai-model-select">
                  Modèle d'IA
                </label>
                <select
                  id="ai-model-select"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  style={{ width: '100%', padding: '0.55rem', borderRadius: '8px' }}
                >
                  <option value="openai/gpt-oss-120b">GPT-OSS 120B (Recommandé)</option>
                  <option value="openai/gpt-oss-20b">GPT-OSS 20B (Plus rapide)</option>
                </select>

                {isPediatrieTarget ? (
                  <p className="muted" style={{ margin: '0.45rem 0 0', fontSize: '0.78rem' }}>
                    La génération se concentre sur les points clés et les cartes. Aucun nouveau QCM ni vrai/faux ne sera créé.
                  </p>
                ) : (
                  <label className="ai-lecture-option" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.78rem', marginTop: '0.45rem', color: 'var(--text-secondary)' }}>
                    <input type="checkbox" checked={isMcqFocused} onChange={(e) => setIsMcqFocused(e.target.checked)} />
                    Optimiser pour les QCM & annales d'examen
                  </label>
                )}
              </div>
            </div>

            {/* Modal Bottom Actions */}
            <div className="ai-lecture-footer">
              <span className="muted" style={{ fontSize: '0.8rem' }}>
                Génération avec Groq.
              </span>
              {resumeNotice && isPediatrieTarget && !loading && (
                <div role="status" style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                  <span>Reprendre à la partie {resumeNotice.next}/{resumeNotice.total}</span>
                  <button type="button" className="btn ghost btn-sm" onClick={() => {
                    localStorage.removeItem(`lecture-progress:v2:${resumeNotice.id}`);
                    localStorage.removeItem(`lecture-resume-id:${selectedModuleId}:${customName.trim().toLocaleLowerCase('fr')}`);
                    setResumeNotice(null);
                  }}>Repartir de zéro</button>
                </div>
              )}
              <div style={{ display: 'flex', gap: '0.75rem' }}>
                <button type="button" className="btn ghost" onClick={onClose} disabled={loading}>
                  Annuler
                </button>
                <button
                  type="button"
                  className="btn primary"
                  onClick={handleGenerate}
                  disabled={loading}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}
                >
                  {loading ? (
                    <>
                      <Loader2 size={16} className="spin" />
                      Traitement en cours...
                    </>
                  ) : (
                    <>
                      <BrainCircuit size={16} />
                      {resumeNotice ? 'Reprendre la génération' : 'Générer le cours interactif'}
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
