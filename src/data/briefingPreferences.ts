import {projectGoal} from './projectGoal';
import type {KnowledgeNote} from './knowledgeNotes';
import {briefingAudiences, type BriefingAudience} from './leadershipBriefing';

export function briefingPreferences(project:{name:string;description?:string},saved?:KnowledgeNote['projectBriefing']) {
  const audience:BriefingAudience=saved?.audience && Object.prototype.hasOwnProperty.call(briefingAudiences,saved.audience) ? saved.audience : 'department';
  const innovation=saved?.innovation ?? /AI\s*LAB|Token\s*Ops|创新业务/iu.test(project.name+' '+projectGoal(project).goal);
  return {audience,innovation};
}
