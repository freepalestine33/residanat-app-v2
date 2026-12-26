import { useEffect, useState } from 'react';
import { Header } from '../components/layout/Header';
import { TabBar } from '../components/layout/TabBar';
import { coreTabs } from '../components/layout/tabs';
import { db } from '../db/db';
import { blobToBase64 } from '../lib/images';
import { useAuthStore } from '../stores/authStore';
import { useSettingsStore } from '../stores/settingsStore';
import { useSyncStore } from '../stores/syncStore';
import { formatMediaBytes, getMediaUsage, MEDIA_LIMIT_BYTES } from '../lib/mediaUsage';

const LOCAL_KEYS = [
  'sa_settings_v1',
  'sa_settings_updated_at',
  'sa_active_study_session_v1',
  'sa_streak',
  'sa_error_count',
  'sa_errors_v3',
  'sa_prog_favorites',
  'sa_sync_last_at',
  'sa_srs_v3',
  'sa_log_v4',
  'sa_lectures_v1',
  'sa_custom_cards_v1',
  'sa_meta_v3',
  'sa_scope_v1',
  'sa_prog_done_v1',
  'sa_header_collapsed_v1',
];

export function SettingsPage() {
  const { user, configured, loading: authLoading, error: authError, success: authSuccess, sendMagicLink, signOut, updateProfile, clearError } = useAuthStore();
  const { status, error: syncError, initialChoiceRequired, syncNow, chooseInitialSync } = useSyncStore();
  const { theme, setTheme } = useSettingsStore();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [exportError, setExportError] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [mediaUsage, setMediaUsage] = useState<number | null>(null);
  const [pendingSync, setPendingSync] = useState<number | null>(null);
  const [profileEditing, setProfileEditing] = useState(false);
  const [fullName, setFullName] = useState('');
  const [studyYear, setStudyYear] = useState('');
  const [wilaya, setWilaya] = useState('');

  const refreshPendingSync = async () => setPendingSync(await db.syncQueue.count().catch(() => null));
  useEffect(() => { void refreshPendingSync(); }, []);
  useEffect(() => { void getMediaUsage().then(setMediaUsage).catch(() => setMediaUsage(null)); }, []);
  useEffect(() => {
    const metadata = user?.user_metadata as Record<string, unknown> | undefined;
    setFullName(typeof metadata?.full_name === 'string' ? metadata.full_name : '');
    setStudyYear(typeof metadata?.study_year === 'string' ? metadata.study_year : '');
    setWilaya(typeof metadata?.wilaya === 'string' ? metadata.wilaya : '');
  }, [user]);

  const sendLink = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    clearError();
    await sendMagicLink(email);
    if (!useAuthStore.getState().error) setSent(true);
  };

  const exportData = async () => {
    setExportError('');
    try {
      const [cards, quizResults, notes, userLectures] = await Promise.all([
        db.cards.toArray(),
        db.quizResults.toArray(),
        db.notes.toArray(),
        db.userLectures.toArray(),
      ]);
      const serializedNotes = await Promise.all(notes.map(async (note) => ({
        ...note,
        image: note.image instanceof Blob ? { mime: note.image.type, base64: await blobToBase64(note.image) } : note.image,
      })));
      const payload = {
        version: 1,
        exportedAt: new Date().toISOString(),
        cards,
        quizResults,
        notes: serializedNotes,
        userLectures,
        customCards: await db.customCards.toArray(),
        modules: await db.modules.toArray(),
        errors: JSON.parse(localStorage.getItem('sa_errors_v3') || '[]') as unknown,
        settings: JSON.parse(localStorage.getItem('sa_settings_v1') || '{}') as unknown,
        streak: localStorage.getItem('sa_streak'),
      };
      const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `residanat-backup-${new Date().toISOString().slice(0, 10)}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (reason) {
      setExportError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const importData = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    setExportError('');
    setMessage('');
    setBusy(true);
    try {
      const payload: unknown = JSON.parse(await file.text());
      if (!payload || typeof payload !== 'object' || (payload as { version?: unknown }).version !== 1) {
        throw new Error('Ce fichier de sauvegarde est invalide ou sa version n’est pas prise en charge.');
      }
      const data = payload as Record<string, unknown>;
      const listKeys = ['cards', 'quizResults', 'notes', 'userLectures', 'customCards', 'modules'] as const;
      for (const key of listKeys) {
        if (data[key] !== undefined && !Array.isArray(data[key])) throw new Error(`La section « ${key} » est invalide.`);
      }
      const records = (key: typeof listKeys[number]) => (data[key] as Record<string, unknown>[] | undefined) ?? [];
      const notes = records('notes').map((note) => {
        const image = note.image;
        const imageData = image && typeof image === 'object' ? image as Record<string, unknown> : null;
        if (imageData && typeof imageData.base64 === 'string') {
          const mime = typeof imageData.mime === 'string' ? imageData.mime : 'application/octet-stream';
          const binary = atob(imageData.base64);
          const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
          return { ...note, image: new Blob([bytes], { type: mime }) };
        }
        return note;
      });
      await db.transaction('rw', [db.cards, db.quizResults, db.notes, db.userLectures, db.customCards, db.modules], async () => {
        await Promise.all([
          db.cards.bulkPut(records('cards') as never[]),
          db.quizResults.bulkPut(records('quizResults') as never[]),
          db.notes.bulkPut(notes as never[]),
          db.userLectures.bulkPut(records('userLectures') as never[]),
          db.customCards.bulkPut(records('customCards') as never[]),
          db.modules.bulkPut(records('modules') as never[]),
        ]);
      });
      if (data.errors !== undefined) localStorage.setItem('sa_errors_v3', JSON.stringify(data.errors));
      if (data.settings !== undefined) localStorage.setItem('sa_settings_v1', JSON.stringify(data.settings));
      if (typeof data.streak === 'string') localStorage.setItem('sa_streak', data.streak);
      setMessage('Sauvegarde importée sur cet appareil. Rechargez la page pour voir toutes les modifications.');
    } catch (reason) {
      setExportError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };

  const clearLocalData = async () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      await Promise.all([
        db.cards.clear(),
        db.attempts.clear(),
        db.quizResults.clear(),
        db.notes.clear(),
        db.userLectures.clear(),
        db.syncQueue.clear(),
      ]);
      for (const key of LOCAL_KEYS) localStorage.removeItem(key);
      setConfirmClear(false);
      setMessage('Local study data cleared. Cloud data was not deleted and may sync back after sign-in.');
    } catch (reason) {
      setExportError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };

  const runSync = async () => {
    if (!user) return;
    setBusy(true);
    await syncNow(user);
    setBusy(false);
    void refreshPendingSync();
  };

  const initialSync = async (choice: 'upload' | 'download') => {
    if (!user) return;
    setBusy(true);
    await chooseInitialSync(user, choice);
    setBusy(false);
    void refreshPendingSync();
  };

  const logOut = async () => {
    setBusy(true);
    await signOut();
    setBusy(false);
  };

  const saveProfile = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    clearError();
    if (!fullName.trim() || !studyYear || !wilaya.trim()) {
      useAuthStore.setState({ error: 'Renseignez votre nom, votre année d’étude et votre wilaya.' });
      return;
    }
    await updateProfile({ fullName: fullName.trim(), studyYear, wilaya: wilaya.trim() });
    if (!useAuthStore.getState().error) setProfileEditing(false);
  };

  return (
    <>
      <Header />
      <TabBar tabs={coreTabs} />
      <main className="wrap settings-wrap">
        <header className="settings-page-heading">
          <p className="eyebrow">Préférences</p>
          <h1>Paramètres</h1>
          <p className="muted">Gérez votre compte, vos préférences et les données de révision de cet appareil.</p>
        </header>
        <section className="panel settings-section">
          <p className="eyebrow">Compte</p>
          <h2>Votre compte</h2>
          {!configured && <p className="notice error">La connexion cloud n’est pas configurée. Renseignez l’URL Supabase et la clé anon dans l’environnement de déploiement.</p>}
          {configured && !user && (
            <form className="note-form" onSubmit={(event) => void sendLink(event)}>
              <p className="muted">Connectez-vous par lien e-mail pour synchroniser vos données de révision entre vos appareils. Vos changements restent sur cet appareil hors ligne.</p>
              <label>
                <span className="field-label">Adresse e-mail</span>
                <input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
              </label>
              <button className="btn" type="submit" disabled={authLoading}>{authLoading ? 'Envoi…' : 'Envoyer le lien de connexion'}</button>
              {sent && <p className="notice success" role="status">Consultez votre boîte de réception pour ouvrir le lien de connexion.</p>}
              {authError && <p className="notice error" role="alert">{authError}</p>}
            </form>
          )}
          {user && (
            <>
              <article className="student-profile-card">
                <div className="student-profile-avatar" aria-hidden="true">
                  {(fullName.trim()[0] || user.email?.[0] || 'E').toUpperCase()}
                </div>
                <div className="student-profile-main">
                  <p className="eyebrow">Profil étudiant</p>
                  <h3>{fullName.trim() || 'Étudiant EasyMed'}</h3>
                  <div className="student-profile-details">
                    <span>{user.email}</span>
                    <span>{studyYear || 'Année non renseignée'}</span>
                    <span>{wilaya || 'Wilaya non renseignée'}</span>
                  </div>
                </div>
                <button className="btn ghost btn-sm student-profile-edit" type="button" onClick={() => setProfileEditing((value) => !value)}>
                  {profileEditing ? 'Fermer' : 'Modifier'}
                </button>
              </article>
              {profileEditing && (
                <form className="note-form student-profile-form" onSubmit={(event) => void saveProfile(event)}>
                  <label>
                    <span className="field-label">Nom complet</span>
                    <input type="text" autoComplete="name" required value={fullName} onChange={(event) => setFullName(event.target.value)} />
                  </label>
                  <div className="student-profile-form-grid">
                    <label>
                      <span className="field-label">Année de médecine</span>
                      <select required value={studyYear} onChange={(event) => setStudyYear(event.target.value)}>
                        <option value="">Sélectionner</option>
                        {['1ère année','2e année','3e année','4e année','5e année','6e année','Résidanat'].map((year) => <option key={year} value={year}>{year}</option>)}
                      </select>
                    </label>
                    <label>
                      <span className="field-label">Wilaya</span>
                      <input type="text" autoComplete="address-level1" required value={wilaya} onChange={(event) => setWilaya(event.target.value)} list="settings-wilayas-list" />
                      <datalist id="settings-wilayas-list">
                        {['Adrar','Chlef','Laghouat','Oum El Bouaghi','Batna','Béjaïa','Biskra','Béchar','Blida','Bouira','Tamanrasset','Tébessa','Tlemcen','Tiaret','Tizi Ouzou','Alger','Djelfa','Jijel','Sétif','Saïda','Skikda','Sidi Bel Abbès','Annaba','Guelma','Constantine','Médéa','Mostaganem','M’Sila','Mascara','Ouargla','Oran','El Bayadh','Illizi','Bordj Bou Arréridj','Boumerdès','El Tarf','Tindouf','Tissemsilt','El Oued','Khenchela','Souk Ahras','Tipaza','Mila','Aïn Defla','Naama','Aïn Témouchent','Ghardaïa','Relizane','Timimoun','Bordj Badji Mokhtar','Ouled Djellal','Béni Abbès','In Salah','In Guezzam','Touggourt','Djanet','El M’Ghair','El Meniaa'].map((item) => <option key={item} value={item} />)}
                      </datalist>
                    </label>
                  </div>
                  <button className="btn btn-sm" type="submit" disabled={authLoading}>Enregistrer le profil</button>
                </form>
              )}
              {authSuccess && <p className="notice success" role="status">{authSuccess}</p>}
              <div className="settings-sync-card">
                <div className="settings-sync-heading">
                  <div>
                    <p className="eyebrow">Synchronisation</p>
                    <strong>{status}</strong>
                  </div>
                  <span className={`settings-sync-indicator${status === 'offline' ? ' is-offline' : ''}`} aria-hidden="true" />
                </div>
                <p className="muted">Gardez vos révisions à jour sur vos appareils. Les cours restent accessibles hors ligne.</p>
                {syncError && <p className="notice error sync-detail" role="alert">{syncError}</p>}
                <button className="btn" type="button" disabled={busy || status === 'offline'} onClick={() => void runSync()}>{busy ? 'Synchronisation…' : 'Synchroniser maintenant'}</button>
              </div>
              {pendingSync !== null && pendingSync > 0 && (
                <p className="notice" role="status">
                  {pendingSync} élément{pendingSync === 1 ? '' : 's'} en attente d’envoi sur cet appareil.
                  {syncError ? ' Le dernier échec est affiché ci-dessus — corrigez-le puis synchronisez à nouveau.' : ''}
                </p>
              )}
              {initialChoiceRequired && (
                <div className="notice">
                  <strong>Choisissez comment démarrer sur cet appareil.</strong>
                  <p>Vos données locales et cloud seront fusionnées. Les enregistrements les plus récents et la progression de révision seront préservés.</p>
                  <div className="btn-row">
                    <button className="btn" type="button" disabled={busy} onClick={() => void initialSync('upload')}>Envoyer les données locales</button>
                    <button className="btn ghost" type="button" disabled={busy} onClick={() => void initialSync('download')}>Télécharger les données cloud</button>
                  </div>
                </div>
              )}
              {authError && <p className="notice error" role="alert">{authError}</p>}
            </>
          )}
        </section>

        <section className="panel appearance-panel">
          <div>
            <p className="eyebrow">Apparence</p>
            <h2>Votre thème</h2>
            <p className="muted">Votre préférence est enregistrée sur cet appareil et synchronisée avec votre compte.</p>
          </div>
          <div className="theme-switch" role="group" aria-label="Thème de couleur">
            <button type="button" className={theme === 'light' ? 'theme-choice active' : 'theme-choice'} aria-pressed={theme === 'light'} onClick={() => setTheme('light')}>Clair</button>
            <button type="button" className={theme === 'dark' ? 'theme-choice active' : 'theme-choice'} aria-pressed={theme === 'dark'} onClick={() => setTheme('dark')}>Sombre</button>
          </div>
        </section>

        <section className="panel settings-section">
          <p className="eyebrow">Sauvegarde et stockage</p>
          <h2>Données sur cet appareil</h2>
          <p className="muted">Vos données de révision sont conservées dans ce navigateur et restent accessibles hors ligne. Effacer cet appareil ne supprime pas votre copie cloud.</p>
          {mediaUsage !== null && (
            <p className="muted">Médias joints (photos et mémos vocaux) : <strong>{formatMediaBytes(mediaUsage)} / {formatMediaBytes(MEDIA_LIMIT_BYTES)}</strong> utilisés.</p>
          )}
          <div className="btn-row">
            <button className="btn ghost" type="button" onClick={() => void exportData()}>Exporter une sauvegarde JSON</button>
            <label className="btn ghost" htmlFor="backup-import">Importer une sauvegarde JSON</label>
            <input id="backup-import" type="file" accept=".json,application/json" onChange={(event) => void importData(event)} disabled={busy} style={{ display: 'none' }} />
            <button className="btn ghost" type="button" disabled={busy} onClick={() => void clearLocalData()}>{confirmClear ? 'Confirmer l’effacement local' : 'Effacer les données locales'}</button>
            {confirmClear && <button className="btn ghost" type="button" onClick={() => setConfirmClear(false)}>Annuler</button>}
          </div>
          {exportError && <p className="notice error" role="alert">{exportError}</p>}
          {message && <p className="notice success" role="status">{message}</p>}
        </section>
        {configured && user && (
          <section className="panel settings-logout-panel" aria-label="Session du compte">
            <div>
              <p className="eyebrow">Session</p>
              <p className="muted">Connecté en tant que {user.email}</p>
            </div>
            <button className="btn settings-logout" type="button" disabled={busy || authLoading} onClick={() => void logOut()}>
              {busy || authLoading ? 'Déconnexion…' : 'Se déconnecter'}
            </button>
          </section>
        )}
      </main>
    </>
  );
}
