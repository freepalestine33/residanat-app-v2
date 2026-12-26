import { useState } from 'react';
import { Check, Pencil, Search, Tag, X } from 'lucide-react';

interface Props { id: string; label: string; fullText: string; options: Array<{ t: string; ok: boolean }>; onSaveKey: (options: Array<{ t: string; ok: boolean }>) => void }
const storageKey = (id: string) => `residanat:qcm-tags:${id}`;
const tagListKey = 'residanat:qcm-tag-list:v1';
const readTags = (key: string) => { try { return (localStorage.getItem(key) ?? '').split(',').map((tag) => tag.trim()).filter(Boolean); } catch { return []; } };
const readTagList = () => { try { const value = JSON.parse(localStorage.getItem(tagListKey) ?? '[]'); return Array.isArray(value) ? value.filter((tag): tag is string => typeof tag === 'string') : []; } catch { return []; } };
export function QcmQuestionActions({ id, label, fullText, options, onSaveKey }: Props) {
  const [tagsOpen, setTagsOpen] = useState(false);
  const [keyOpen, setKeyOpen] = useState(false);
  const [tags, setTags] = useState<string[]>(() => readTags(storageKey(id)));
  const [tagList, setTagList] = useState<string[]>(() => [...new Set([...readTagList(), ...readTags(storageKey(id))])]);
  const [newTag, setNewTag] = useState('');
  const [draft, setDraft] = useState(options.map((option) => option.ok));
  const saveTags = () => { setTagsOpen(false); try { localStorage.setItem(storageKey(id), tags.join(', ')); } catch { /* storage may be unavailable */ } };
  const createTag = () => {
    const value = newTag.trim();
    if (!value) return;
    const updated = [...new Set([...tagList, value])];
    setTagList(updated);
    setTags((current) => current.includes(value) ? current : [...current, value]);
    setNewTag('');
    try { localStorage.setItem(tagListKey, JSON.stringify(updated)); } catch { /* storage may be unavailable */ }
  };
  const search = async () => {
    window.open(`https://www.google.com/search?q=${encodeURIComponent(fullText)}`, '_blank', 'noopener,noreferrer');
  };
  return <div className="qcm-card-actions">
    <button className="card-web-search-button" type="button" title="Rechercher cette question" aria-label="Rechercher cette question" onClick={() => void search()}><Search size={17} /></button>
    <button className="card-web-search-button" type="button" title={tags.length ? `Tags : ${tags.join(', ')}` : 'Ajouter des tags'} aria-label="Ajouter ou modifier les tags" onClick={() => setTagsOpen(true)}><Tag size={17} />{tags.length > 0 && <span className="card-note-count">{tags.length}</span>}</button>
    <button className="card-web-search-button" type="button" title="Modifier la clé" aria-label="Modifier la clé" onClick={() => { setDraft(options.map((option) => option.ok)); setKeyOpen(true); }}><Pencil size={16} /></button>
    {tagsOpen && <div className="qcm-action-popover">
      <strong>Classer cette question</strong>
      {tagList.length ? <div className="qcm-tag-list">{tagList.map((tag) => <label className="qcm-tag-choice" key={tag}><input type="checkbox" checked={tags.includes(tag)} onChange={() => setTags((current) => current.includes(tag) ? current.filter((item) => item !== tag) : [...current, tag])} />{tag}</label>)}</div> : <span className="muted">Aucun tag créé pour le moment.</span>}
      <div className="qcm-tag-create"><input aria-label="Nouveau tag" value={newTag} onChange={(event) => setNewTag(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); createTag(); } }} placeholder="Créer un nouveau tag" /><button className="btn btn-sm" type="button" onClick={createTag}>Créer</button></div>
      <button className="btn btn-sm" type="button" onClick={saveTags}>Enregistrer</button><button className="icon-button" type="button" aria-label="Fermer" onClick={() => setTagsOpen(false)}><X size={16} /></button>
    </div>}
    {keyOpen && <div className="qcm-action-popover"><strong>Modifier la clé · {label}</strong>{options.map((option, index) => <label className="qcm-key-option" key={index}><input type="checkbox" checked={draft[index]} onChange={(event) => setDraft((current) => current.map((value, i) => i === index ? event.target.checked : value))} />{String.fromCharCode(65 + index)}. {option.t}</label>)}<button className="btn btn-sm" type="button" onClick={() => { onSaveKey(options.map((option, index) => ({ ...option, ok: draft[index] }))); setKeyOpen(false); }}><Check size={15} /> Enregistrer</button><button className="icon-button" type="button" aria-label="Fermer" onClick={() => setKeyOpen(false)}><X size={16} /></button></div>}
  </div>;
}
