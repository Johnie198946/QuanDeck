import assert from 'node:assert/strict';
import { ProjectUpdateReader, createProjectSnapshotSync, mergeProjectUpdates, readProjectById, subscribeWorkbenchSnapshots } from '../src/data/projectUpdates';
import { createEmptySnapshot } from '../src/data/projectStorage';
import { LocalWorkdeckDataSource } from '../src/data/repository';
import { projectDiscussionRecords } from '../src/data/projectRelayMemory';

const make = (id: string) => createEmptySnapshot({ id, name: id, description: '', color: '#A94435', createdAt: '2026-11-17T00:00:00Z' });
const deferred = <T,>() => { let resolve!: (value: T) => void; let reject!: (error: Error) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };

async function main() {
  let emptyNotifications = 0;
  const emptyReader = new ProjectUpdateReader();
  const emptySync = createProjectSnapshotSync({listProjects: async () => [], readProjectUpdates: async known => emptyReader.read([], known)}, () => emptyNotifications++);
  await emptySync.refresh(); await emptySync.refresh();
  assert.equal(emptyNotifications, 1, 'empty workspace still initializes consumers once');
  const legacy = make('legacy'); const legacyUpdates: unknown[] = [];
  const legacySync = createProjectSnapshotSync({listProjects: async () => [structuredClone(legacy)]}, values => legacyUpdates.push(values[0].defaultAgent));
  await legacySync.refresh(); legacy.defaultAgent = 'changed-without-business-version'; await legacySync.refresh();
  assert.deepEqual(legacyUpdates, ['', 'changed-without-business-version']);
  const first = make('one'), second = make('two');
  const removedProject = make('removed');
  removedProject.project.deletedAt = '2026-11-19T00:00:00.000Z';
  const targetIds: (string | undefined)[] = [];
  const legacySource = {listProjects:async (id?: string) => { targetIds.push(id); return [second,removedProject,first]; }};
  assert.equal(await readProjectById(legacySource,'one'),first);
  assert.equal(await readProjectById(legacySource,'removed'),undefined);
  assert.equal(await readProjectById(legacySource,'missing'),undefined);
  assert.equal(await readProjectById(legacySource,undefined),undefined);
  assert.deepEqual(targetIds,['one','removed','missing'],'an absent target must not fall through to an unscoped read');
  first.journal.summary = '保留实际正文';
  const reader = new ProjectUpdateReader();
  const initial = reader.read([first, second]);
  assert.equal(initial.snapshots.length, 2);
  initial.snapshots[0].journal.summary = '不能通过读取结果修改台帐';
  assert.equal(first.journal.summary, '保留实际正文');
  let reads = 0;
  const unchanged = reader.read([first, second], initial.revisions, id => { reads++; return id === 'one' ? first : second; });
  assert.equal(reads, 0, 'unchanged projects are not read/cloned');
  assert.deepEqual(unchanged.snapshots, []);
  const previous = initial.snapshots;
  assert.equal(mergeProjectUpdates(previous, unchanged), previous);
  const revised = { ...second, defaultAgent: 'new-agent' };
  const update = reader.read([first, revised], initial.revisions);
  assert.equal(update.snapshots.length, 1, 'same business version with changed configuration still reaches the client');
  const merged = mergeProjectUpdates(previous, update);
  assert.equal(merged[0], previous[0]); assert.notEqual(merged[1], previous[1]);
  assert.equal(merged[1].defaultAgent, 'new-agent');
  const removed = reader.read([revised], update.revisions);
  assert.deepEqual(mergeProjectUpdates(merged, removed).map(value => value.project.id), ['two']);
  assert.equal(new ProjectUpdateReader().read([revised], removed.revisions).snapshots.length, 1, 'restart/restore invalidates read cursors');
  assert.throws(() => reader.read([first], [] as never), /游标/);
  assert.throws(() => mergeProjectUpdates([], unchanged), /不完整/);

  const changes: unknown[] = [], calls: Record<string,string>[] = [];
  const pending = deferred<ReturnType<ProjectUpdateReader['read']>>();
  const current = reader.read([first, revised]);
  const sync = createProjectSnapshotSync({listProjects: async () => { throw Error('must use delta'); }, readProjectUpdates: async known => {
    calls.push(known); return calls.length === 1 ? pending.promise : reader.read([first, revised], known);
  }}, values => changes.push(values));
  const requests = Array.from({length: 40}, () => sync.refresh());
  assert.equal(calls.length, 1, 'burst shares the in-flight request');
  pending.resolve(current); await Promise.all(requests);
  assert.equal(calls.length, 2, 'one trailing reconciliation preserves changes during the read');
  assert.equal(changes.length, 1, 'no extra render for unchanged response');
  await sync.refresh(); assert.equal(changes.length, 1);
  sync.dispose(); await sync.refresh(); assert.equal(calls.length, 3);

  for (const native of [false,true]) {
    let calls=0;
    const stale = deferred<void>();
    const sent:string[][]=[];
    const projects = async () => {
      if (++calls === 1) { await stale.promise; return [first,second]; }
      return [second];
    };
    const source = createProjectSnapshotSync({
      listProjects:projects,
      ...(native && {readProjectUpdates:async (known:Record<string,string>)=>reader.read(await projects(),known)}),
    }, values=>sent.push(values.map(value=>value.project.id)));
    const beforeDeletion=source.refresh(), afterDeletion=source.refresh();
    stale.resolve();
    await Promise.all([beforeDeletion,afterDeletion]);
    assert.deepEqual(sent,[['two']], 'an older read cannot reintroduce deleted work into the UI or notifier');
    source.dispose();
  }

  const delayed = deferred<ReturnType<ProjectUpdateReader['read']>>();
  const cancelled = createProjectSnapshotSync({ listProjects: async () => [], readProjectUpdates: () => delayed.promise }, () => { throw Error('disposed source updated UI'); });
  const wait = cancelled.refresh(); cancelled.dispose(); delayed.resolve(current); await wait;
  let fail = true, received = 0;
  const recovery = createProjectSnapshotSync({ listProjects: async () => [], readProjectUpdates: async known => {
    if (fail) { fail = false; throw Error('temporary'); } return reader.read([first], known);
  }}, () => received++);
  await assert.rejects(recovery.refresh(), /temporary/); await recovery.refresh(); assert.equal(received, 1);

  let raceProject = make('race'), raceNotifications = 0;
  const raceReader = new ProjectUpdateReader();
  const raceSync = createProjectSnapshotSync({listProjects: async () => [], readProjectUpdates: async known => raceReader.read([raceProject], known)}, () => {
    raceNotifications++;
    if (raceNotifications === 1) queueMicrotask(() => { raceProject = {...raceProject, defaultAgent: 'late-change'}; void raceSync.refresh(); });
  });
  await raceSync.refresh();
  assert.equal(raceNotifications, 2, 'the final microtask must not strand the last project update');

  // Native invalidations carry no full snapshot. One shared delta pull updates
  // the active view and catalog, including switches during an in-flight load.
  const initialLoad = deferred<ReturnType<typeof make>>();
  const nativePending = deferred<ReturnType<ProjectUpdateReader['read']>>();
  const nativeReader = new ProjectUpdateReader();
  let nativeProjects = [make('native-a'), make('native-b')], nativeCalls = 0, nativeLoads = 0;
  let invalidate!: (change: {activeProjectId: string}) => void;
  const activeValues: ReturnType<typeof make>[] = [], catalogs: ReturnType<typeof make>[][] = [];
  const native = subscribeWorkbenchSnapshots({
    load: () => { nativeLoads++; return initialLoad.promise; },
    subscribe: () => { throw Error('native mode must not subscribe to full snapshots'); },
    subscribeProjectChanges: listener => { invalidate = listener; return () => {}; },
    listProjects: async () => { throw Error('native mode must use delta'); },
    readProjectUpdates: async known => ++nativeCalls === 1 ? nativePending.promise : nativeReader.read(nativeProjects, known),
  }, {active: value => activeValues.push(value), projects: values => catalogs.push(values), error: error => { throw error; }});
  invalidate({activeProjectId: 'native-b'});
  const nativeFirst = nativeReader.read(nativeProjects);
  nativeProjects = [nativeProjects[0], {...nativeProjects[1], version: 2}];
  for (let i=0;i<40;i++) invalidate({activeProjectId: 'native-b'});
  nativePending.resolve(nativeFirst);
  await native.refresh();
  assert.equal(nativeCalls, 2, 'native burst needs only initial pull and one trailing reconciliation');
  assert.equal(nativeLoads, 1, 'no full active load is required for a normal invalidation');
  assert.equal(activeValues.at(-1)?.project.id, 'native-b'); assert.equal(activeValues.at(-1)?.version, 2);
  assert.equal(catalogs[0][0], catalogs.at(-1)![0], 'unchanged project references survive native updates');
  initialLoad.resolve(make('native-a')); await Promise.resolve(); await native.refresh();
  assert.equal(activeValues.at(-1)?.project.id, 'native-b', 'late initial load cannot undo a project switch');
  const activeB = activeValues.at(-1);
  nativeProjects = [{...nativeProjects[0], version: 3}, nativeProjects[1]];
  invalidate({activeProjectId: 'native-b'}); await native.refresh();
  assert.equal(activeValues.at(-1), activeB, 'background project updates do not replace the active object');
  invalidate({activeProjectId: 'native-a'}); await native.refresh();
  assert.equal(activeValues.at(-1)?.version, 3, 'selection switches even when the delta contains no new snapshot');
  const beforeDisposed = activeValues.length; native.dispose(); await native.refresh();
  assert.equal(activeValues.length, beforeDisposed);

  let emptyInvalidate!: (change: {activeProjectId: string}) => void;
  const nativeEmptyValues: ReturnType<typeof make>[] = [];
  const nativeEmpty = subscribeWorkbenchSnapshots({load: async () => make(''), listProjects: async () => [], readProjectUpdates: async () => ({projectIds: [], revisions: {}, snapshots: []}), subscribe: () => {throw Error('must use invalidations');}, subscribeProjectChanges: listener => {emptyInvalidate=listener;return () => {}; }}, {active: value => nativeEmptyValues.push(value), projects: () => {}, error: error => {throw error;}});
  emptyInvalidate({activeProjectId: ''}); await nativeEmpty.refresh();
  assert.equal(nativeEmptyValues.at(-1)?.project.id, '', 'empty workspace can initialize without a phantom project'); nativeEmpty.dispose();

  let legacyListener!: (snapshot: ReturnType<typeof make>) => void;
  const legacyActive: string[] = [];
  const legacySubscription = subscribeWorkbenchSnapshots({load: async () => make('legacy'), listProjects: async () => [make('legacy')], subscribe: listener => { legacyListener=listener; return () => {}; }}, {active: value => legacyActive.push(value.project.id), projects: () => {}, error: error => {throw error;}});
  legacyListener(make('legacy-push')); await legacySubscription.refresh();
  assert.deepEqual(legacyActive, ['legacy-push'], 'legacy source push still wins over a late initial load'); legacySubscription.dispose();

  const stored = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  } });
  const repository = new LocalWorkdeckDataSource();
  const emptyActive: ReturnType<typeof make>[] = [], emptyCatalogs: ReturnType<typeof make>[][] = [], emptyErrors: unknown[] = [];
  const emptyWorkbench = subscribeWorkbenchSnapshots(repository, {
    active: value => emptyActive.push(value), projects: values => emptyCatalogs.push(values), error: error => emptyErrors.push(error),
  });
  await new Promise(resolve => setTimeout(resolve, 0));
  await emptyWorkbench.refresh();
  assert.equal(emptyActive.at(-1)?.project.id, '', 'a real empty local Proxy starts without a phantom command or project');
  assert.deepEqual(emptyCatalogs.at(-1), []);
  assert.deepEqual(emptyErrors, [], 'optional subscriptions cannot dispatch an empty-workspace business command');
  const projectId = (await repository.createProject({name: '增量读取回归'})).projectId!;
  await emptyWorkbench.refresh();
  assert.equal(emptyActive.at(-1)?.project.id, projectId, 'first project is delivered through the real synchronous local subscription');
  assert(emptyCatalogs.at(-1)!.some(project => project.project.id === projectId));
  const notificationsBeforeDispose = emptyActive.length;
  assert.doesNotThrow(() => { emptyWorkbench.dispose(); emptyWorkbench.dispose(); }, 'unsubscribe stays callable and idempotent');
  const siblingId = (await repository.createProject({name: '无变化项目'})).projectId!;
  assert.equal(emptyActive.length, notificationsBeforeDispose, 'disposed local listener receives no later project changes');
  assert.deepEqual(emptyErrors, []);
  const start = await repository.readProjectUpdates({});
  assert(start.projectIds.includes(projectId));
  assert.equal((await repository.readProjectUpdates(start.revisions)).snapshots.length, 0);
  let signals = 0, activeCopies = 0;
  const offChanges = repository.subscribeInvalidations(() => signals++);
  const selected: [string, string?][] = [];
  const stopActive = repository.subscribeActiveChanges((id, value) => {
    selected.push([id,value?.project.name]);
    if (value) {
      assert(!('journal' in value || 'sessions' in value || 'outputs' in value));
      value.project.name = '桌面订阅的私有副本';
    }
  });
  const clone = globalThis.structuredClone;
  try {
    globalThis.structuredClone = (value,options) => {
      if ((value as {project?:{id:string}})?.project?.id === siblingId) activeCopies++;
      return clone(value,options);
    };
    const scoped = await readProjectById(repository,projectId);
    assert.equal(scoped?.project.id,projectId);
    scoped!.project.name = '只在界面改动';
    assert.equal((await readProjectById(repository,projectId))?.project.name,'增量读取回归');
    assert.deepEqual(await repository.listProjects('missing'),[]);
    assert.deepEqual(await repository.listProjects('constructor'),[]);
    assert.equal(activeCopies,0,'targeted reads must not copy the current foreground project');
    await repository.updateProject(projectId, {name: '已修改名称'});
  } finally { globalThis.structuredClone = clone; }
  assert.equal(signals,1,'a background edit invalidates the catalog once');
  assert.deepEqual(selected,[[siblingId,undefined]],'desktop receives the selection without reprocessing unrelated content');
  assert.equal(activeCopies,0,'a signal alone should never clone the unrelated active project');
  const actual = await repository.readProjectUpdates(start.revisions);
  assert.deepEqual(actual.snapshots.map(project => project.project.id), [projectId], 'a mutation must not clone or transmit unrelated projects');
  assert.equal(actual.revisions[siblingId], start.revisions[siblingId]);
  assert.equal(actual.snapshots.find(project => project.project.id === projectId)?.project.name, '已修改名称');
  const seen: string[] = [];
  const mutate = repository.subscribe(value => {
    seen.push(value.project.name);
    value.project.name = '只在订阅方修改';
  });
  await repository.updateProject(projectId, {ownerName:'后台修改'});
  assert.deepEqual(seen,['无变化项目'],'one update of the active view per non-active edit');
  assert.equal((await repository.load()).project.name,'无变化项目');
  const compare = repository.subscribe(value => seen.push(value.project.name));
  await repository.updateProject(siblingId, {name:'当前项目'});
  assert.deepEqual(seen,['无变化项目','当前项目','当前项目'],'independent subscribers cannot mutate each other');
  assert.deepEqual(selected.at(-1),[siblingId,'当前项目']);
  assert.equal((await repository.load()).project.name,'当前项目');
  assert.equal(signals,3);
  compare();
  offChanges(); offChanges();
  await repository.updateProject(siblingId,{name:'保留原值'});
  assert.equal((await repository.load()).project.name,'保留原值','the sole full subscriber cannot mutate stored data');
  mutate();
  await repository.switchProject(projectId);
  assert.deepEqual(selected.at(-1),[projectId,'已修改名称']);
  assert.equal((await repository.load()).project.name,'已修改名称');
  await repository.deleteProject(projectId);
  assert.deepEqual(selected.at(-1),[siblingId,'保留原值']);
  stopActive();
  assert.equal(signals,3,'the same invalidation listener may be disposed twice');
  assert(!(await repository.readProjectUpdates(actual.revisions)).projectIds.includes(projectId));
  const created = await repository.createTaskWithAttachments('核对来源', [], siblingId);
  assert(created.ok && created.taskId);
  const taskId = created.taskId;
  let sourceChanges = 0;
  const stopSources = repository.subscribeActiveChanges((id, source) => {
    assert.equal(id, siblingId);
    assert(source);
    const task = source.tasks.find(row => row.id === taskId);
    assert(task?.inputs);
    assert.equal(task?.originalTitle, '原始任务');
    assert.equal(task?.createdFrom?.type, 'suggestion');
    assert.deepEqual(task.inputs, [{id:'human', text:'用户说明', autoReviewCheckpointId:undefined},
      {id:'automatic', text:'自动审核', autoReviewCheckpointId:'review'}]);
    assert(!('journal' in source || 'outputs' in source || 'sessions' in source));
    assert(!('notebookMemory' in source.project || 'attachments' in source.project || 'goalHistory' in source.project));
    assert.equal(source.project.description, '核对当前仓库地址');
    assert.equal(source.project.goalSource, 'human');
    assert.deepEqual(repository.readProjectLocationSources(id), source);
    source.project.memoryLocations!.sourceDirectory = '/changed-by-observer';
    task.inputs[0].text = '订阅方修改';
    sourceChanges++;
  });
  repository.mutateRuntimeProject(siblingId, draft => {
    draft.project.description = '核对当前仓库地址';
    draft.project.goalSource = 'human';
    draft.project.memoryLocations = {sourceDirectory:'/fixture'};
    draft.project.notebookMemory = projectDiscussionRecords(siblingId, []);
    draft.project.goalHistory = [{revision:1, text:'历史项目说明', at:'2026-12-01T10:00:00Z'}];
    draft.project.attachments = [];
    const task = draft.tasks[taskId];
    task.originalTitle = '原始任务';
    task.createdFrom = {type:'suggestion',id:'proposal'};
    task.inputs = [
      {id:'human',text:'用户说明',at:draft.now,attachments:[]},
      {id:'automatic',text:'自动审核',at:draft.now,autoReviewCheckpointId:'review'},
    ];
  });
  stopSources();
  assert.equal(sourceChanges, 1);
  assert.equal(repository.readProjectLocationSources(siblingId).project.memoryLocations?.sourceDirectory,'/fixture');
  assert.throws(()=>repository.readProjectLocationSources(projectId),/不可用/);
  assert.deepEqual(await repository.listProjects(projectId),[], 'removed projects are absent from directed reads');
  assert.equal((await repository.load()).tasks[taskId].inputs?.[0].text, '用户说明');
  console.log('Project updates: unchanged reads, opaque cursor invalidation, deletions, stable references, coalescing, disposal, retry and repository integration passed');
}
void main();
