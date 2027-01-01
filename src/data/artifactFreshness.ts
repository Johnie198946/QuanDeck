import type { CollaborationArtifact } from './collaboration';
import { firstBy } from './recordLookup';
import { applicableSharedDecisions } from './sharedDecisions';
import { projectSpecArtifactReader } from './specLineage';
import type { Snapshot } from './types';

/** Validate a dependency once per walk. A shared source is valid only after
 * all its dependencies have passed. A link to the active path is a cycle. */
export function hasFreshSources(
  snapshot: Snapshot,
  root: CollaborationArtifact | undefined,
  lookup = firstBy(snapshot.collaboration?.artifacts ?? [], row => row.id, true),
): boolean {
  const c = snapshot.collaboration;
  if (!c || !root) return false;
  const valid = (row: CollaborationArtifact) =>
    c.freshness[row.id] !== 'stale' && c.freshness[row.id] !== 'unknown' &&
    !(row.expiresAt && Date.parse(row.expiresAt) <= Date.now()) &&
    !(c.tasks[row.key]?.acceptedArtifactId === row.id &&
      applicableSharedDecisions(snapshot, row.key).some(d => !d.selectedOptionId));
  if (!valid(root)) return false;
  const sources = root.sourceIds;
  if (!sources.length) return true;

  const stack = [{ id: root.id, sources, next: 0 }];
  const state = new Map<string, 'active' | 'checked'>([[root.id, 'active']]);
  while (stack.length) {
    const frame = stack[stack.length - 1];
    if (frame.next === frame.sources.length) {
      state.set(frame.id, 'checked');
      stack.pop();
      continue;
    }
    const id = frame.sources[frame.next++];
    const known = state.get(id);
    if (known === 'active') return false;
    if (known === 'checked') continue;
    const row = lookup(id);
    if (!row || !valid(row)) return false;
    state.set(id, 'active');
    stack.push({ id, sources: row.sourceIds, next: 0 });
  }
  return true;
}

export function createArtifactFreshnessReader(snapshot: Snapshot, batch = true) {
  const { artifact, stale } = projectSpecArtifactReader(snapshot, batch);
  return (id: string) => !!snapshot.collaboration && !stale(id) &&
    hasFreshSources(snapshot, artifact(id), artifact);
}

export function isCollaborationArtifactFresh(snapshot: Snapshot, artifactId: string): boolean {
  return createArtifactFreshnessReader(snapshot, false)(artifactId);
}
