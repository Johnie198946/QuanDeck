import type { Snapshot } from './types';

export interface ProjectUpdates {
  projectIds: string[];
  revisions: Record<string, string>;
  snapshots: Snapshot[];
}

/** Read cursors are not business versions or authorization tokens. A new backend
 * lifetime changes the namespace, including when a backup restores old versions. */
export class ProjectUpdateReader {
  private readonly namespace = crypto.randomUUID();
  private readonly revisions = new WeakMap<Snapshot, string>();
  private sequence = 0;

  read(projects: Snapshot[], known: Record<string, string> = {}, read?: (id: string) => Snapshot): ProjectUpdates {
    if (!known || typeof known !== 'object' || Array.isArray(known) || Object.keys(known).length > 10000 ||
      Object.values(known).some(value => typeof value !== 'string' || value.length > 120)) throw Error('项目读取游标无效');
    const current = projects.filter(project => !project.project.deletedAt && project.project.id);
    const revisions: Record<string, string> = Object.create(null);
    const snapshots: Snapshot[] = [];
    for (const project of current) {
      const id = project.project.id;
      let revision = this.revisions.get(project);
      if (!revision) { revision = `${this.namespace}:${++this.sequence}`; this.revisions.set(project, revision); }
      revisions[id] = revision;
      if (known[id] !== revision) snapshots.push(read ? read(id) : structuredClone(project));
    }
    return { projectIds: current.map(project => project.project.id), revisions, snapshots };
  }
}

/** Keep unrelated project objects stable. Full membership also removes deleted
 * projects; changed snapshots never silently revive a removed project. */
export function mergeProjectUpdates(previous: Snapshot[], update: ProjectUpdates): Snapshot[] {
  const items = new Map(previous.map(project => [project.project.id, project]));
  for (const project of update.snapshots) items.set(project.project.id, project);
  const next = update.projectIds.map(id => {
    const value = items.get(id);
    if (!value) throw Error('项目增量数据不完整，请重新读取');
    return value;
  });
  return next.length === previous.length && next.every((value, index) => value === previous[index]) ? previous : next;
}

interface ProjectUpdateSource {
  listProjects(projectId?: string): Promise<Snapshot[]>;
  readProjectUpdates?(known: Record<string, string>): Promise<ProjectUpdates>;
}

/** Narrow desktop reads before cloning and IPC. Older sources can still
 * return the full list, so always check ownership and deletion on receipt. */
export async function readProjectById(source: Pick<ProjectUpdateSource, 'listProjects'>, projectId: string | undefined) {
  if (!projectId) return undefined;
  const snapshots = await source.listProjects(projectId);
  return snapshots.find(({project}) => project.id === projectId && !project.deletedAt);
}

/** Coalesce bursts without dropping a change received during an in-flight read. */
export function createProjectSnapshotSync(source: ProjectUpdateSource, changed: (projects: Snapshot[]) => void) {
  let projects: Snapshot[] = [], known: Record<string, string> = {};
  let pending: Promise<void> | null = null, dirty = false, disposed = false, initialized = false;
  const refresh = (): Promise<void> => {
    if (disposed) return Promise.resolve();
    dirty = true;
    if (pending) return pending;
    pending = (async () => {
      while (dirty && !disposed) {
        dirty = false;
        let next: Snapshot[];
        if (source.readProjectUpdates) {
          const update = await source.readProjectUpdates(known);
          if (disposed) return;
          // An invalidation during the read can be a deletion. Do not publish
          // the older membership or advance its cursor before reading again.
          if (dirty) continue;
          next = mergeProjectUpdates(projects, update);
          known = update.revisions;
        } else {
          // Compatibility with remote servers predating the incremental endpoint.
          const values = await source.listProjects();
          if (disposed) return;
          if (dirty) continue;
          // Legacy services have no opaque cursor and may update configuration
          // without a business version. Prefer correctness over guessing equality.
          next = values;
        }
        if (!initialized || next !== projects) { initialized = true; projects = next; changed(next); }
      }
    })().finally(() => {
      pending = null;
      // An event can arrive between loop completion and promise finalization.
      if (dirty && !disposed) return refresh();
    });
    return pending;
  };
  return { refresh, current: () => projects, dispose: () => { disposed = true; } };
}

interface WorkbenchSnapshotSource extends ProjectUpdateSource {
  load(): Promise<Snapshot>;
  subscribe(listener: (snapshot: Snapshot) => void): () => void;
  subscribeProjectChanges?(listener: (change: { activeProjectId: string }) => void): () => void;
}

/** Native windows receive only an invalidation and share one coalesced delta pull
 * for the active project and catalog. Older HTTP/browser sources keep full pushes.
 * An initial read may finish after a switch; its older selection must not win. */
export function subscribeWorkbenchSnapshots(source: WorkbenchSnapshotSource, handlers: {
  active(snapshot: Snapshot): void;
  projects(projects: Snapshot[]): void;
  error(error: unknown): void;
}) {
  let disposed = false, receivedPush = false, activeProjectId: string | undefined;
  // A command-routing Proxy may fabricate an async function for any unknown
  // property. Only an explicitly present subscription capability is callable.
  const subscribeChanges = 'subscribeProjectChanges' in source && typeof source.subscribeProjectChanges === 'function'
    ? source.subscribeProjectChanges.bind(source) : undefined;
  const sync = createProjectSnapshotSync(source, handlers.projects);
  const refresh = async () => {
    await sync.refresh();
    if (disposed || !subscribeChanges || activeProjectId === undefined) return;
    const snapshot = sync.current().find(value => value.project.id === activeProjectId);
    if (snapshot) handlers.active(snapshot);
    else {
      // No projects remain (or a concurrent deletion changed the selection).
      // Only this exceptional path needs a full active read.
      const expected = activeProjectId;
      const value = await source.load();
      if (!disposed && activeProjectId === expected) handlers.active(value);
    }
  };
  const failed = (error: unknown) => { if (!disposed) handlers.error(error); };
  const off = subscribeChanges ? subscribeChanges(change => {
    if (disposed) return;
    receivedPush = true; activeProjectId = change.activeProjectId;
    void refresh().catch(failed);
  }) : source.subscribe(value => {
    if (disposed) return;
    receivedPush = true; activeProjectId = value.project.id;
    handlers.active(value);
    void refresh().catch(failed);
  });
  void source.load().then(value => {
    if (disposed) return;
    if (!receivedPush) { activeProjectId = value.project.id; handlers.active(value); }
    return refresh();
  }).catch(failed);
  return { refresh, dispose: () => { if (disposed) return; disposed = true; off(); sync.dispose(); } };
}
