import assert from 'node:assert/strict';
import { emptyKnowledge, parseKnowledge, type KnowledgeLibrary, type KnowledgeNote } from '../src/data/knowledgeNotes';
import { buildKnowledgeIndex, buildNoteGraph, buildPersonalNoteGraph, searchKnowledge } from '../src/data/knowledgeIndex';
import { eraseKnowledgeNote } from '../src/data/deleteKnowledgeNote';
import { projectKnowledgeCandidates } from '../src/data/projectKnowledgeCandidates';
import { createKnowledgeSubscription } from '../src/data/knowledgeUpdates';
import { mutateKnowledge, onKnowledgeChange, readKnowledge } from '../src/data/knowledgeStore';
import { unpublishedNotes } from '../src/components/knowledge/noteDraft';

function unopenedDrafts() {
  const prefix='quandeck.note-draft.v1.';
  const entries=new Map(['saved.a','saved.b','removed.a','new.a','new.b'].map((key,i)=>[
    prefix+key, JSON.stringify({title:key,body:'示例',editedAt:new Date(i*1000).toISOString(),incoming:[]}),
  ]));
  const reads:string[]=[];
  Object.assign(globalThis,{localStorage:{
    ...Object.fromEntries(entries),
    getItem(key:string){ reads.push(key); return entries.get(key)??null; },
  }});
  try {
    const drafts=unpublishedNotes(new Set(['saved','removed']));
    assert.deepEqual(drafts.map(note=>[note.id,note.title]),[['new','new.b']]);
    assert.deepEqual(reads,[prefix+'new.a',prefix+'new.b'],'do not parse stored or deleted notes while listing drafts');
  } finally { Reflect.deleteProperty(globalThis,'localStorage'); }
}

async function writerNotifications() {
  let current = JSON.stringify(emptyKnowledge());
  let signal: (() => void) | undefined;
  const bridge = {
    readKnowledge: async () => current,
    compareKnowledge: async (expected: string, value: string) => {
      if (current !== expected) return false;
      current = value;
      signal?.();
      return true;
    },
    onKnowledgeChange: (fn: () => void) => {
      signal = fn;
      return () => { signal = undefined; };
    },
  };
  const page = Object.assign(new EventTarget(), { quandeckDesktop: bridge });
  Object.assign(globalThis, { window: page });
  try {
    let events = 0;
    const off = onKnowledgeChange(() => events++);
    await mutateKnowledge(library => { library.deletedNoteIds = ['old']; });
    assert.equal(events, 1, 'a host broadcast and successful compare need only one refresh');
    signal?.();
    assert.equal(events, 2, 'other windows can still invalidate the view');
    off();
    assert.equal(signal, undefined);
    Reflect.deleteProperty(bridge, 'onKnowledgeChange');
    const local = onKnowledgeChange(() => events++);
    await mutateKnowledge(library => { (library.deletedNoteIds ??= []).push('second'); });
    local();
    assert.equal(events, 3, 'hosts without notifications keep the local refresh');
  } finally {
    Reflect.deleteProperty(globalThis, 'window');
  }
}

async function deletedNotesStayDeleted() {
  const at = '2026-11-24T09:00:00Z';
  const file = {id:'common', name:'共用.txt', type:'text/plain', size:2};
  const old: KnowledgeNote = {
    id:'gone', title:'冬日旅行', body:'林区车站备忘', createdAt:at, updatedAt:at,
    revision:1, attachments:[file,{...file,id:'old-file',name:'车站备忘.txt'}], expansions:[], history:[],
  };
  const kept = {...old,id:'keep',body:'港口步行路线',attachments:[file]};
  const conflict: KnowledgeLibrary = {...emptyKnowledge(),notes:[old,kept],deletedNoteIds:[old.id],
    manualGraphLinks:[[old.id,kept.id]]};
  const raw = JSON.stringify(conflict);
  const index = buildKnowledgeIndex(conflict,[]);
  assert.deepEqual(searchKnowledge(index,'冬日旅行').filter(row=>row.kind==='note').map(row=>row.noteId),[kept.id]);
  assert.deepEqual(searchKnowledge(index,'车站备忘'),[]);
  assert.deepEqual(index.map(row=>row.id),['note:keep','note:keep:file:common']);
  for (const graph of [buildNoteGraph(conflict),buildPersonalNoteGraph(conflict)]) {
    assert.deepEqual(graph.notes,[kept]);
    assert.equal(graph.edges.length,0);
  }
  assert.ok(!projectKnowledgeCandidates(conflict,[],'林区车站备忘').some(row=>row.id==='note:gone'));
  assert.equal(JSON.stringify(conflict),raw,'indexing must not mutate the source');
  const view = parseKnowledge(raw);
  assert.deepEqual(view.notes,[kept]);
  assert.deepEqual(view.deletedNoteIds,[old.id]);
  assert.equal(view.orphanedNoteFiles,undefined,'reading cannot schedule file removal');
  assert.throws(()=>parseKnowledge(JSON.stringify({...conflict,deletedNoteIds:[null]})),/删除记录/);

  let stored=raw, compares=0;
  const bridge = {
    readKnowledge: async () => stored,
    compareKnowledge: async (expected:string,next:string) => {
      compares++;
      assert.equal(expected,stored,'compare the original snapshot, not the filtered view');
      if (compares===2) {
        const concurrent = parseKnowledge(stored);
        eraseKnowledgeNote(concurrent,kept.id);
        stored=JSON.stringify(concurrent);
        return false;
      }
      stored=next;
      return true;
    },
  };
  Object.assign(globalThis,{window:Object.assign(new EventTarget(),{quandeckDesktop:bridge})});
  try {
    assert.deepEqual((await readKnowledge()).notes,[kept]);
    assert.equal(stored,raw);
    await mutateKnowledge(library=>{library.notes[0].libraryStarred=true;});
    const saved = JSON.parse(stored);
    assert.deepEqual(saved.notes,[{...kept,libraryStarred:true}]);
    assert.deepEqual(saved.orphanedNoteFiles,['old-file']);
    assert.deepEqual(saved.manualGraphLinks,[]);
    await assert.rejects(mutateKnowledge(lib=>{lib.notes.push(old)}),/已删除/);
    await assert.rejects(mutateKnowledge(lib=>{delete lib.deletedNoteIds}),/已删除/);
    assert.equal(compares,1,'do not submit a stale replacement');

    // Another window deletes the remaining note between reading and committing.
    await assert.rejects(mutateKnowledge(lib=>{lib.notes=[kept]}),/已删除/);
    assert.equal(compares,2,'the retry must check the new deletion record');
    assert.deepEqual((await readKnowledge()).notes,[]);
    assert.deepEqual(JSON.parse(stored).deletedNoteIds,[old.id,kept.id]);
  } finally { Reflect.deleteProperty(globalThis,'window'); }
}

async function main() {
  unopenedDrafts();
  await deletedNotesStayDeleted();
  const reads: Array<{resolve: (value: KnowledgeLibrary) => void; reject: (reason: Error) => void}> = [];
  const watched = new Set<() => void>();
  let broadcast = true;
  const subscribe = createKnowledgeSubscription(
    () => new Promise((resolve, reject) => { reads.push({resolve, reject}); }),
    change => { watched.add(change); return () => watched.delete(change); },
    () => broadcast,
  );
  const signal = () => watched.forEach(notify => notify());
  const views: KnowledgeLibrary[] = [];
  const errors: string[] = [];
  const listeners = Array.from({length: 30}, () => subscribe(view => {
    assert(view.ready);
    views.push(view.library);
    if (view.error) errors.push(view.error);
  }));
  assert.equal(watched.size, 1);
  await Promise.resolve();
  assert.equal(reads.length, 1, 'simultaneous readers share the first read');
  signal(); signal(); signal();
  reads[0].resolve(emptyKnowledge());
  await Promise.resolve();
  assert.equal(views.length, 0, 'do not deliver an invalidated read');
  assert.equal(reads.length, 2);
  const latest = emptyKnowledge();
  reads[1].resolve(latest);
  await Promise.resolve();
  assert.equal(views.length, 30);
  assert(views.every(value => value === latest));
  const extra = subscribe(view => views.push(view.library));
  assert.equal(views.at(-1), latest);
  assert.equal(reads.length, 2);
  extra();

  signal();
  await Promise.resolve();
  reads[2].reject(new Error('读取失败'));
  await Promise.resolve();
  assert.equal(errors.length, 30);
  const retry = subscribe(view => views.push(view.library));
  await Promise.resolve();
  assert.equal(reads.length, 4, 'opening another view retries a transient failure');
  retry();
  for (const dispose of listeners) dispose();
  assert.equal(watched.size, 0);
  const last = subscribe(view => views.push(view.library));
  await Promise.resolve();
  assert.equal(reads.length, 5);
  const restored = emptyKnowledge();
  reads[4].resolve(restored);
  reads[3].resolve(latest);
  await Promise.resolve();
  assert.equal(views.at(-1), restored, 'late completion after unmount cannot overwrite a reopened view');
  assert.equal(views.length, 62);
  last();
  assert.equal(subscribe.snapshot().library, restored);
  const incoming = subscribe(view => views.push(view.library));
  await Promise.resolve();
  assert.equal(reads.length, 5, 'a same-commit page switch keeps the live view');
  assert.equal(watched.size, 1);
  assert.equal(views.at(-1), restored);
  incoming();
  signal();
  assert.equal(subscribe.snapshot().ready, false, 'a change during handoff immediately invalidates the snapshot');
  const next = subscribe(view => views.push(view.library));
  await Promise.resolve();
  assert.equal(reads.length, 6);
  const changed = emptyKnowledge();
  reads[5].resolve(changed);
  await Promise.resolve();
  assert.equal(views.at(-1), changed);
  next();
  await Promise.resolve();
  assert.equal(watched.size, 0);
  assert.equal(subscribe.snapshot().ready, false, 'no cached library after leaving the last reader');
  broadcast = false;
  const reopened = subscribe(() => {});
  await Promise.resolve();
  assert.equal(reads.length, 7);
  reads[6].resolve(emptyKnowledge());
  await Promise.resolve();
  assert.equal(subscribe.snapshot().ready, false, 'without broadcasts a new page must revalidate');
  reopened();
  assert.equal(watched.size, 0);
  await writerNotifications();
  console.log('Knowledge subscriptions passed · one read, coalescing, errors, reopen');
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
