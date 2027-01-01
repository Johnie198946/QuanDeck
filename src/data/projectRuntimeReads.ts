import type { RuntimeConnectionBinding } from './runtimeContracts';
import type { Snapshot } from './types';

// projectMemoryLocations reads explicit repository declarations from these
// fields only. Keep the ledger, sessions, attachments and outputs out of this
// observer, even on a write to the foreground project.
export function projectLocationSources({project, tasks, collaboration}: Snapshot) {
  const {id, name, deletedAt, description, goalSource, memoryLocations} = project;
  return {
    project: {id, name, deletedAt, description, goalSource, memoryLocations: memoryLocations && structuredClone(memoryLocations)},
    tasks: Object.values(tasks).map(({id, title, originalTitle, createdFrom, inputs}) => ({
      id, title, originalTitle, createdFrom: createdFrom && {type: createdFrom.type},
      inputs: inputs?.map(({id, text, autoReviewCheckpointId}) => ({id, text, autoReviewCheckpointId})),
    })),
    collaboration: {
      reviews: collaboration?.reviews?.map(({id, reviewer, note}) => ({id, reviewer, note})),
    },
  };
}

function normalizedDirectory(value: string) {
  const path = value.replace(/\\/g, '/').replace(/\/+$/, '');
  return /^[a-z]:/i.test(path) ? path.toLowerCase() : path;
}

/** Return only the name required by the conflict message. */
export function connectionOwner(projects: Snapshot[], projectId: string, connection: RuntimeConnectionBinding) {
  const directory = normalizedDirectory(connection.projectPath);
  return projects.find(project => !project.project.deletedAt && project.project.id !== projectId &&
    Object.values(project.runtimeConnections ?? {}).some(binding =>
      binding.connectionId === connection.connectionId ||
      binding.tool === connection.tool && normalizedDirectory(binding.projectPath) === directory))?.project.name;
}

export interface SourceClaim {
  projectId: string;
  sessionId: string;
  runId: string;
  tool: RuntimeConnectionBinding['tool'];
  connectionId: string;
  sourceSessionId: string;
}

/** Share the ownership check between the library scan and the atomic write. */
export function runtimeSourceConflict(snapshot: Snapshot, claim: SourceClaim) {
  return Object.values(snapshot.sessions).some(owner =>
    (snapshot.project.id !== claim.projectId || owner.id !== claim.sessionId) &&
    (owner.runtime?.runId === claim.runId || (owner.source?.tool === claim.tool &&
      owner.source.connectionId === claim.connectionId && owner.source.sessionId === claim.sourceSessionId)));
}
