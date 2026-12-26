import assert from 'node:assert/strict';
import { emptyKnowledge, type KnowledgeLibrary } from '../src/data/knowledgeNotes';
import { createKnowledgeSubscription } from '../src/data/knowledgeUpdates';
import { mutateKnowledge, onKnowledgeChange } from '../src/data/knowledgeStore';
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
    await mutateKnowledge(library => { library.deletedNoteIds = ['second']; });
    local();
    assert.equal(events, 3, 'hosts without notifications keep the local refresh');
  } finally {
    Reflect.deleteProperty(globalThis, 'window');
  }
}

async function main() {
  unopenedDrafts();
  const reads: Array<{resolve: (value: KnowledgeLibrary) => void; reject: (reason: Error) => void}> = [];
  const watched = new Set<() => void>();
  const subscribe = createKnowledgeSubscription(
    () => new Promise((resolve, reject) => { reads.push({resolve, reject}); }),
    change => { watched.add(change); return () => watched.delete(change); },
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
  assert.equal(watched.size, 0);
  await writerNotifications();
  console.log('Knowledge subscriptions passed · one read, coalescing, errors, reopen');
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
