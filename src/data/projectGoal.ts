import type { Snapshot } from './types';

// File identity belongs to an attachment. In early projects a pasted image
// label was copied wholesale into the project description during note dispatch.
const pastedFile = /(?:^|[\s(（])(?:[a-f\d]{32,64}|[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12})\.(?:png|jpe?g|webp|gif|heic|avif)(?=$|[\s)）])/ig;
export function projectGoal(project:Pick<Snapshot['project'],'description'|'goalSource'|'goalRevision'>) {
  const original = project.description?.trim() || '';
  const text = original.replace(/!\[[^\]]*\]\(attachment:[^)]+\)/gi,'').replace(pastedFile,' ').trim();
  const reference = project.goalSource === 'selection' ||
    (!project.goalSource && text!==original && text.length<=100);
  const goal = reference ? '' : project.goalSource==='human' ? original : text;
  return {
    goal,
    revision:project.goalRevision ?? 0,
    source:reference ? 'selection' as const : goal ? 'human' as const : 'missing' as const,
    ...(reference && text && {reference:text.replace(/[：:]\s*$/,'')}),
  };
}
