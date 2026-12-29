import { taskRequirementsReader, readableCriteria } from '../../src/data/projections/taskRequirements';
import {taskRequestTitle} from '../../src/data/taskBriefFields';
import type {KnowledgeNote} from '../../src/data/knowledgeNotes';
import type { Snapshot } from '../../src/data/types';
import type { ProjectBranch } from '../../src/data/projections/projectBranches';
import { methodEvidence, progressEvidence } from '../../src/data/projections/analysisTaskEvidence';

import type { ChatScope } from '../../src/data/projectChatRecords';
export type { ChatScope } from '../../src/data/projectChatRecords';

export function branchFacts(snapshot: Snapshot, branches: ProjectBranch[], branch: ProjectBranch, notes?:KnowledgeNote[]) {
  const current=taskRequirementsReader(snapshot,notes)(branch.taskId,branch.itemId);
  const method=methodEvidence(snapshot,branch.task,undefined,branch.row.session,branch.item);
  const reported=progressEvidence(snapshot,branch.task,branch.row,undefined,branch.item)
    .filter(card=>card.activity || card.detail).slice(0,3);
  return {
    名称:branch.title, 父任务:branch.parentTitle, 状态:branch.status, 进度:branch.percent, 说明:branch.detail,
    最近记录:reported.map(c=>[c.activity,c.detail].filter(Boolean).join(' · ')),
    目标:method.summary&&method.summary===branch.task.originalTitle?taskRequestTitle(branch.task):method.summary || branch.item?.expected || branch.title,
    任务背景:current?.background,验收方案:current?.plan,
    验收标准:current?readableCriteria(current):[],
    预期成果:current?.deliverable,
    资料:[...method.files,...method.inputs.map(i=>[i.title,i.line && '第 '+i.line+' 行',i.original].filter(Boolean).join(' · '))],
    交付:branch.row.results.filter(r=>(r.record.itemId ?? undefined)===branch.itemId)
      .map(r=>[r.record.title || r.record.text,r.status].filter(Boolean).join(' · ')),
    子任务:branches.filter(b=>b.parentKey===branch.key).map(b=>b.title+' · '+b.status),
  };
}
export function branchAnswer(question:string,f:ReturnType<typeof branchFacts>):string {
  const name='「'+f.名称+'」';
  // Suggested prompts quote the names of both the branch and its parent. A name
  // such as “核对访谈来源” is an identifier, not a request to list source material.
  const intent=question.replace(/「[^」]*」/gu,'').split(f.名称).join('');
  const list=(rows:string[])=>rows.map(s=>'- '+s).join('\n');
  if(/验收|标准/.test(intent))
    return [f.验收标准.length?name+'保存的验收标准：\n\n'+list(f.验收标准):name+'尚未单独记录验收标准。',
      f.验收方案&&'验收方案：'+f.验收方案,f.预期成果&&'预期成果：'+f.预期成果].filter(Boolean).join('\n\n');
  if(/用到|资料|来源|附件/.test(intent))
    return f.资料.length ? name+'关联的资料：\n\n'+list(f.资料) : name+'尚未关联资料。';
  if(/已经交付|交付了|结果|产出/.test(intent))
    return f.交付.length ? name+'已有交付记录：\n\n'+list(f.交付) : name+'尚无已提交的成果。';
  if(/分成|哪些子任务|下级任务/.test(intent))
    return f.子任务.length ? name+'下的直接子任务：\n\n'+list(f.子任务) : name+'还没有子任务。';
  if(/做什么|目标|内容/.test(intent))
    return [name+'的任务目标：\n\n'+f.目标,f.任务背景&&'任务背景：'+f.任务背景,f.预期成果&&'预期成果：'+f.预期成果].filter(Boolean).join('\n\n');
  const lead=name+'当前'+f.状态+(f.进度===undefined?'':'，已记录 '+f.进度+'%')+'。';
  const detail=[...new Set([f.说明,...f.最近记录].filter((s):s is string=>!!s && s!==f.状态))];
  return detail.length ? lead+'\n\n'+list(detail) : lead+'目前没有更详细的执行回报。';
}

export function questionBranch(scope: ChatScope | undefined, question: string, branches: ProjectBranch[]) {
  if(scope)return branches.find(b=>b.taskId===scope.taskId && b.itemId===scope.itemId);
  const matches=branches.filter(b=>question.includes(b.title) && b.title.trim());
  return matches.length===1?matches[0]:undefined;
}
