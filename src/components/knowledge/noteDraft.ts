import { localValues } from '../../integration/protectedStorage';
import {atlasFileIds} from '../../data/maps/routeAtlasTypes';
import type { OutputAttachment } from '../../data/types';
import { hashText } from '../../data/contentHash';
import { sameTableSizes, type NoteTableSizes } from '../../data/noteTableSizes';
import { blankNote, KNOWLEDGE_FILES, noteDisplayTitle, updateNote, type KnowledgeNote } from '../../data/knowledgeNotes';
export { blankNote };
import { mutateKnowledge } from '../../data/knowledgeStore';
import { normalFileLimit, removeOutputFile, saveOutputFile } from '../../data/outputFiles';

const prefix = 'quandeck.note-draft.v1.';
const idleMs = 30_000;
const maximumWait = 120_000;
const scratchIdle = 160;
const scratchMaximumWait = 600;
let writerKey = '';
function draftWriter() {
  if (writerKey) return writerKey;
  try {
    writerKey = sessionStorage.getItem('quandeck.note-draft-writer') || crypto.randomUUID();
    sessionStorage.setItem('quandeck.note-draft-writer', writerKey);
  } catch { writerKey = crypto.randomUUID(); }
  return writerKey;
}
export class NoteDraftConflictError extends Error {
  constructor(readonly stored: KnowledgeNote) {
    super('笔记有新版本，刚才的修改已保留。请核对两个版本。');
    this.name = 'NoteDraftConflictError';
  }
}

type Draft = {
  routeCards?: KnowledgeNote['routeCards'];
  editVisit?: string;
  base?: { textHash: string; tableSizes?: NoteTableSizes };
  inherited?: Record<string, string>;
  tableSizes?: NoteTableSizes;
  title: string;
  body: string;
  incoming: KnowledgeNote['attachments'];
  baseRevision?: number;
  editedAt: string;
};
type DraftView = Draft & { dirty: boolean; saving: boolean; error?: string; conflict?: KnowledgeNote; saved?: KnowledgeNote };
export interface DraftSession {
  // A view may bookmark a selection until the next text edit. Never persisted.
  bodyBookmark?: symbol;
  prepareQuestion?:import('../../state/assistantThread').PrepareWorkspace;
  activeVisit?: string;
  noteId: string;
  scratchKey: string;
  scratch?: { timer: number; deadline: number; notify: boolean };
  discarded?: boolean;
  onDiscard?:()=>void;
  view: DraftView;
  observe: (listener: () => void) => () => void;
  listeners: Set<() => void>;
  pending: Set<Promise<void>>;
  timer?: number;
  firstPendingEdit?: number;
  saving?: Promise<KnowledgeNote | undefined>;
  previews: Map<string, string>;
  uploadedIds: Map<string, string>;
}
const sessions = new Map<string, DraftSession>();
const parseDraft = (key: string): Draft | undefined => {
  try {
    const raw = localValues.getItem(key);
    const draft = raw && JSON.parse(raw) as Draft;
    return draft && typeof draft.title === 'string' && typeof draft.body === 'string' && Array.isArray(draft.incoming) ? draft : undefined;
  } catch { return; }
};
function scratchNoteId(key: string) {
  return key.slice(prefix.length).split('.')[0];
}
function scratchEntries(id?: string, excluded?: ReadonlySet<string>) {
  try {
    const start = id ? prefix + id + '.' : prefix;
    return Object.keys(localStorage).filter(key => key.startsWith(start) && !excluded?.has(scratchNoteId(key)))
      .flatMap(key => { const draft = parseDraft(key); return draft ? [{ key, draft }] : []; })
      .sort((a, b) => b.draft.editedAt.localeCompare(a.draft.editedAt));
  } catch { return []; }
}
export function unpublishedNotes(saved: ReadonlySet<string>) {
  // The directory only needs drafts without a saved note. Opening a note
  // still checks every writer's version for recovery and conflict handling.
  const seen = new Set(saved);
  return scratchEntries(undefined, saved).flatMap(({ key, draft }) => {
    const id = scratchNoteId(key);
    if (seen.has(id)) return [];
    seen.add(id);
    return [{ ...blankNote(id), title: noteDisplayTitle(draft.title, draft.body), updatedAt: draft.editedAt }];
  });
}

function textHash(note: KnowledgeNote) {
  return hashText(JSON.stringify([note.title, note.body]));
}
function viewOf(note?: KnowledgeNote): DraftView {
  return { routeCards: undefined, inherited: undefined, base: undefined, title: note?.title ?? '', body: note?.body ?? '', tableSizes: note?.tableSizes, incoming: [], baseRevision: note?.revision, editedAt: note?.updatedAt ?? '', dirty: false, saving: false, saved: note };
}
export function noteDraftSession(note: KnowledgeNote, saved: boolean, initialText?: string): DraftSession {
  const existing = sessions.get(note.id);
  if (existing) return existing;
  const ownKey = prefix + note.id + '.' + draftWriter();
  const drafts = scratchEntries(note.id);
  const own = drafts.find(entry => entry.key === ownKey);
  const recovered = own && own.draft.editedAt === drafts[0]?.draft.editedAt ? own : drafts[0];
  // A newer draft may come from a previous app launch. Preserve a different
  // writer-owned draft at its original key until the user can reconcile it.
  let scratchKey = ownKey;
  if (recovered?.key.startsWith(ownKey + '.')) scratchKey = recovered.key;
  else if (own && recovered?.key !== own.key) scratchKey = ownKey + '.' + crypto.randomUUID();
  const stored = recovered && { ...recovered.draft, body: withoutPendingFiles(recovered.draft.body) };
  if (stored && recovered.key !== scratchKey) {
    stored.inherited = { ...stored.inherited, [recovered.key]: hashText(JSON.stringify(recovered.draft)) };
  }
  const view = stored ? { ...stored, dirty: true, saving: false, saved: saved ? note : undefined } : viewOf(saved ? note : undefined);
  const session: DraftSession = { noteId: note.id, scratchKey, view, pending: new Set(), listeners: new Set(), previews: new Map(), uploadedIds: new Map(),
    observe(listener) {
      session.listeners.add(listener);
      return () => {
        session.listeners.delete(listener);
        // Activity and Strict Mode can resubscribe in the same commit.
        if (!session.listeners.size && session.previews.size) queueMicrotask(() => releaseIdlePreviews(session));
      };
    } };
  sessions.set(note.id, session);
  if (initialText) editDraft(session, { body: initialText });
  if (stored) { writeScratch(session); schedule(session); }
  return session;
}
export function beginNoteEditVisit(session: DraftSession) {
  // A recovered/queued draft still belongs to the visit that created it.
  session.activeVisit = (session.view.dirty ? session.view.editVisit : undefined) ?? crypto.randomUUID();
  if (session.view.dirty && !session.view.editVisit) {
    publish(session, { editVisit: session.activeVisit });
    writeScratch(session);
  }
}
// Read only an existing editor session. Observing a note must not recover a
// scratch draft, create a writer, or schedule a save.
export function activeDraftText(noteId:string) {
  const session=sessions.get(noteId);
  if(!session)return;
  return {
    observe:session.observe,
    get dirty(){return session.view.dirty},
    read(revision:number){
      const view=session.view;
      if(!view.dirty)return;
      if(view.conflict||view.baseRevision!==revision)return null;
      return {title:noteDisplayTitle(view.title,view.body),body:view.body};
    }
  };
}
export function unsavedEditTime(noteId:string) {
  const view=sessions.get(noteId)?.view;
  return view?.dirty ? view.editedAt : undefined;
}

// The block editor has its own short debounce. A second writer must drain
// that queue too, even when a modal opens before the next autosave tick.
const blockEditors = new Map<string, () => Promise<KnowledgeNote>>();
export function registerBlockEditor(id:string, flush:()=>Promise<KnowledgeNote>) {
  blockEditors.set(id,flush);
  return () => { if (blockEditors.get(id)===flush) blockEditors.delete(id); };
}
export async function flushCollectionDraft(session:DraftSession) {
  const note = await blockEditors.get(session.noteId)?.();
  if (note) syncSavedNote(session,note);
  await flushDraft(session,true);
}
function publish(session: DraftSession, update: Partial<DraftView>) {
  const oldMinute = unsavedEditTime(session.noteId)?.slice(0,16);
  if (session.bodyBookmark && update.body !== undefined && update.body !== session.view.body)
    session.bodyBookmark = undefined;
  session.view = { ...session.view, ...update };
  session.listeners.forEach(listener => listener());
  if (oldMinute !== unsavedEditTime(session.noteId)?.slice(0,16))
    window.dispatchEvent(new Event('quandeck:note-draft-list'));
}
function cancelScratch(session: DraftSession) {
  if (!session.scratch) return;
  window.clearTimeout(session.scratch.timer);
  session.scratch = undefined;
}
function writeScratch(session: DraftSession, notify = false) {
  notify ||= !!session.scratch?.notify;
  cancelScratch(session);
  if (session.discarded) return;
  try {
    if (session.view.dirty) {
      const { title, body, tableSizes, routeCards, incoming, baseRevision, editedAt, base, inherited, editVisit } = session.view;
      localValues.setItem(session.scratchKey, JSON.stringify({ title, body: withoutPendingFiles(body), tableSizes, routeCards, incoming, baseRevision, editedAt, base, inherited, editVisit }));
    } else {
      localStorage.removeItem(session.scratchKey);
      for (const { key, draft } of scratchEntries(session.noteId)) {
        if (session.view.saved && draft.body === session.view.saved.body && sameTableSizes(draft.tableSizes, session.view.saved.tableSizes) &&
            noteDisplayTitle(draft.title, draft.body) === session.view.saved.title &&
            draft.incoming.every(file => session.view.saved?.attachments.some(saved => saved.id === file.id))) localStorage.removeItem(key);
      }
    }
  } catch {
    publish(session, { error: '暂时无法保存编辑草稿，内容仍在当前窗口。' });
  }
  if (notify && session.view.dirty && !session.view.saved) window.dispatchEvent(new Event('quandeck:note-draft-list'));
}
// Only the protected scratch copy crosses synchronous desktop IPC. Keep the
// live session current on every edit and always drain it before starting a save.
export function flushDraftScratch(session: DraftSession) {
  if (session.scratch) writeScratch(session);
}
function queueScratch(session: DraftSession, notify: boolean) {
  const now = performance.now();
  const deadline = session.scratch?.deadline ?? now + scratchMaximumWait;
  notify ||= !!session.scratch?.notify;
  cancelScratch(session);
  const timer = window.setTimeout(() => flushDraftScratch(session), Math.min(scratchIdle, Math.max(0, deadline - now)));
  session.scratch = { timer, deadline, notify };
}
const pendingLink = /!?\[[^\]]*\]\(attachment:(pending-[0-9a-f-]+)\)/gi;
function withoutPendingFiles(body: string) { return body.replace(pendingLink, ''); }
function schedule(session: DraftSession) {
  window.clearTimeout(session.timer);
  session.firstPendingEdit ??= Date.now();
  const remaining = Math.max(0, session.firstPendingEdit + maximumWait - Date.now());
  session.timer = window.setTimeout(() => { void flushDraft(session).catch(() => {}); }, Math.min(idleMs,remaining));
}
export function syncSavedNote(session: DraftSession, note: KnowledgeNote) {
  const previous = session.view.saved;
  if (session.view.dirty || session.view.saving || previous === note) return;
  if (previous && (note.revision < previous.revision ||
      note.revision === previous.revision && note.updatedAt < previous.updatedAt)) return;
  if (!previous || note.revision !== previous.revision || !sameTableSizes(note.tableSizes, previous.tableSizes)) publish(session, viewOf(note));
  else publish(session, { saved: note });
}
export function editDraft(session: DraftSession, fields: Partial<Pick<Draft, 'title' | 'body' | 'incoming' | 'tableSizes' | 'routeCards'>>, mode?: 'typing') {
  if (session.discarded) return;
  const previous = session.view;
  const base = previous.base ?? (previous.saved && previous.baseRevision === previous.saved.revision ?
    { textHash: textHash(previous.saved), tableSizes: previous.saved.tableSizes } : undefined);
  publish(session, { ...fields, editVisit: session.activeVisit, base, dirty: true, editedAt: new Date().toISOString(), error: undefined });
  const notify = !session.view.saved && previous.dirty && noteDisplayTitle(previous.title,previous.body)!==noteDisplayTitle(session.view.title,session.view.body);
  // The first edit of a new note must appear in the directory immediately.
  if (mode === 'typing' && (previous.saved || previous.dirty)) queueScratch(session, notify);
  else writeScratch(session, notify);
  schedule(session);
}

export function flushDraft(session: DraftSession, drain = false): Promise<KnowledgeNote | undefined> {
  if (session.discarded) return Promise.resolve(undefined);
  flushDraftScratch(session);
  if (session.saving) return drain ? session.saving.then(result => session.view.dirty || session.pending.size ? flushDraft(session, true) : result) : session.saving;
  if (!session.view.dirty && !session.pending.size) return Promise.resolve(session.view.saved);
  window.clearTimeout(session.timer);
  session.firstPendingEdit=undefined;
  const save = async () => {
    while (session.pending.size) await Promise.allSettled(session.pending);
    const captured = session.view;
    if (!captured.dirty) return captured.saved;
    if (captured.baseRevision === undefined && !captured.title.trim() && !captured.body.trim() && !captured.incoming.length) {
      publish(session, { dirty: false });
      writeScratch(session);
      return;
    }
    publish(session, { saving: true, error: undefined });
    try {
      let committed: KnowledgeNote | undefined;
      const now = new Date().toISOString();
      await mutateKnowledge(library => {
        if (session.discarded || library.deletedNoteIds?.includes(session.noteId)) {
          discardNoteDraft(session.noteId);
          return;
        }
        const index = library.notes.findIndex(note => note.id === session.noteId);
        const previous = index < 0 ? undefined : library.notes[index];
        if (!previous && captured.baseRevision !== undefined) throw new Error('找不到原笔记，刚才的修改已保留。');
        const note = previous ?? { ...blankNote(session.noteId), createdAt: captured.editedAt };
        const attachments = [...note.attachments, ...captured.incoming.filter(file => !note.attachments.some(item => item.id === file.id))];
        let tableSizes = captured.tableSizes;
        const baselineSizes = captured.base ? captured.base.tableSizes : captured.saved?.tableSizes;
        if (previous && !sameTableSizes(previous.tableSizes, baselineSizes) && !sameTableSizes(previous.tableSizes, tableSizes)) {
          if (captured.body === previous.body && sameTableSizes(tableSizes, baselineSizes)) tableSizes = previous.tableSizes;
          else { publish(session,{conflict:previous}); throw new NoteDraftConflictError(previous); }
        }
        committed = updateNote(note, { title: captured.title, body: captured.body, editVisit: captured.editVisit, tableSizes, attachments }, now);
        if (previous && previous.revision !== captured.baseRevision && committed !== previous && captured.base?.textHash !== textHash(previous)) {
          publish(session,{conflict:previous});
          throw new NoteDraftConflictError(previous);
        }
        if (captured.routeCards) committed = { ...committed, routeCards: { ...note.routeCards, ...captured.routeCards } };
        if (index < 0) library.notes.push(committed);
        else library.notes[index] = committed;
      });
      if (!committed || session.discarded) return;
      const saved = committed;
      // Only retire recovered copies once a descendant has actually committed.
      // Writers may have continued editing since recovery or CAS retries.
      for (const [key, hash] of Object.entries(captured.inherited ?? {})) {
        if (!key.startsWith(prefix + session.noteId + '.') || key === session.scratchKey) continue;
        const inherited = parseDraft(key);
        if (inherited && hashText(JSON.stringify(inherited)) === hash) localStorage.removeItem(key);
      }
      const next = session.view;
      const remaining = next.incoming.filter(file => !saved.attachments.some(item => item.id === file.id));
      const pendingCards = Object.fromEntries(Object.entries(next.routeCards ?? {}).filter(([key]) => !saved.routeCards?.[key]));
      const newer = Object.keys(pendingCards).length > 0 || next.title !== captured.title || next.body !== captured.body || !sameTableSizes(next.tableSizes,captured.tableSizes) || remaining.length > 0;
      publish(session, newer
        ? { routeCards: pendingCards, error:undefined, conflict:undefined, baseRevision: saved.revision, base: { textHash:textHash(saved), tableSizes:saved.tableSizes }, inherited:undefined, incoming: remaining, saving: false, saved }
        : { ...viewOf(saved), error:undefined, conflict:undefined, title: captured.title });
      writeScratch(session);
      if (newer) schedule(session);
      return saved;
    } catch (error) {
      publish(session, { saving: false, error: error instanceof Error ? error.message : '笔记暂时无法保存，草稿已保留' });
      throw error;
    }
  };
  session.saving = save().finally(() => {
    session.saving = undefined;
    releaseIdlePreviews(session);
  });
  return drain ? flushDraft(session, true) : session.saving;
}

/** The user reviewed this specific stored version. A newer one still fails the normal save check. */
export async function saveReviewedDraft(session:DraftSession, reviewed:KnowledgeNote) {
  if (!session.view.dirty || session.view.conflict!==reviewed || session.saving) return;
  publish(session,{baseRevision:reviewed.revision,base:{textHash:textHash(reviewed),tableSizes:reviewed.tableSizes},saved:reviewed,conflict:undefined,error:undefined});
  writeScratch(session);
  await flushDraft(session,true);
}

const supportedPicture = /^(image\/(?:png|jpeg|gif|webp))$/i;
export const isNotePicture = (file: { type: string }) => supportedPicture.test(file.type);

function clearPreviews(session: DraftSession) {
  for (const url of session.previews.values()) URL.revokeObjectURL(url);
  session.previews.clear();
}

// The editor can close before its upload commits. Keep the local source until
// the saved attachment can be read back, including on save failure or conflict.
function releaseIdlePreviews(session: DraftSession) {
  if (!session.previews.size || session.listeners.size || session.pending.size || session.saving ||
      session.view.dirty || session.view.incoming.length) return;
  clearPreviews(session);
}

export function uploadNoteFiles(
  session: DraftSession, files: File[], insert: (file: File, preview: string, placeholder: string) => void,
  finalized: (placeholder: string, id: string) => void, imported?: ReadonlyMap<File, OutputAttachment>,
) {
  const pending: Promise<void>[] = [];
  const failed: string[] = [];
  for (const file of files) {
    const placeholder = 'pending-' + crypto.randomUUID();
    const url = !imported?.has(file) && isNotePicture(file) && file.size <= normalFileLimit ? URL.createObjectURL(file) : '';
    if (url) session.previews.set(placeholder, url);
    insert(file, url, placeholder);
    const savedFile = imported?.get(file);
    const task = (savedFile ? Promise.resolve(savedFile) : saveOutputFile(KNOWLEDGE_FILES, file)).then(saved => {
      session.previews.delete(placeholder);
      if (session.discarded || !session.view.body.includes(`(attachment:${placeholder})`)) {
        if (url) URL.revokeObjectURL(url);
        failed.push(file.name);
        return removeOutputFile(KNOWLEDGE_FILES, saved.id);
      }
      if (url) session.previews.set(saved.id, url);
      session.uploadedIds.set(placeholder, saved.id);
      finalized(placeholder, saved.id);
      editDraft(session, {
        body: session.view.body.split(`(attachment:${placeholder})`).join(`(attachment:${saved.id})`),
        incoming: [...session.view.incoming, { ...saved, inline: true }],
      });
    }).catch(error => {
      if (!failed.includes(file.name)) failed.push(file.name);
      finalized(placeholder, '');
      session.previews.delete(placeholder);
      if (url) URL.revokeObjectURL(url);
      editDraft(session, { body: session.view.body.replace(pendingLink, (match, id: string) => id === placeholder ? '' : match) });
      publish(session, { error: error instanceof Error ? error.message : '文件暂时未能保存，可重新插入。' });
    }).finally(() => {
      session.pending.delete(task);
      // The desktop preview authorizes reads against the saved note, including immediately after dropping a document.
      if (!url && !session.view.error) void flushDraft(session).catch(() => {});
    });
    session.pending.add(task);
    pending.push(task);
  }
  return Promise.all(pending).then(() => failed);
}

export function noteDraftFiles(id:string) {
  const files=(draft:Draft)=>[...draft.incoming.map(file=>file.id),
    ...Object.values(draft.routeCards ?? {}).filter(card=>card.artwork.noteId===id).flatMap(card=>atlasFileIds(card.artwork))];
  const active=sessions.get(id);
  return [...new Set([...scratchEntries(id).flatMap(entry=>files(entry.draft)),...(active?files(active.view):[])])];
}

export function discardNoteDraft(id:string) {
  const session=sessions.get(id);
  if(session){
    session.discarded=true;
    session.bodyBookmark=undefined;
    cancelScratch(session);
    session.onDiscard?.();
    session.onDiscard=undefined;
    window.clearTimeout(session.timer);
    clearPreviews(session);
    session.uploadedIds.clear();
    session.view=viewOf();
    sessions.delete(id);
  }
  for(const {key} of scratchEntries(id)) localStorage.removeItem(key);
  localStorage.removeItem('quandeck.note-dispatch.destination.v1.'+id);
}
