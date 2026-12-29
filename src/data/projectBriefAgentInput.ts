import {contextSearchTerms} from './collaboration';
import {hashText} from './contentHash';
import {writingExcerpt} from './projectMemoryFacts';
import {activeCriteria,requirementText} from './projections/taskRequirements';
import {isDefaultAcceptanceCriterion} from './taskBriefFields';
import {selectDeliverables,type ConversationFocus} from './projections/conversationMemory';
import {projectProgressRecall} from './projections/projectProgressRecall';
import { homeBoardCards } from './projections/homeBoardData';
import { buildProjectBriefs } from './projections/projectBriefs';
import type { KnowledgeNote } from './knowledgeNotes';
import { buildProjectRelayMemory, projectDiscussionRecords, agentProjectRecords } from './projectRelayMemory';
import { legacyNoteSources } from './noteTaskSource';
import { projectTodoUpdates } from './projectTodoMemory';
import { briefInsightInput } from './projectBriefInsight';
import type { Snapshot } from './types';

/** Rebuild the visible project from saved records. The renderer only sends its project and revision. */
function savedBrief(snapshot: Snapshot, notes: KnowledgeNote[]) {
  const now = Date.now();
  const projectId = snapshot.project.id;
  const legacy = legacyNoteSources([snapshot], notes);
  const referenced = new Set([...legacy.values()].map(source => source.noteId));
  for (const task of Object.values(snapshot.tasks)) {
    for (const input of task.inputs ?? []) if (input.noteSource) referenced.add(input.noteSource.noteId);
  }
  const linked = notes.filter(note => referenced.has(note.id) || note.projectQuotes?.some(quote => quote.projectId === projectId));
  const cards = homeBoardCards([snapshot], linked, legacy, now);
  return buildProjectBriefs([snapshot], cards, linked, now).briefs.find(row => row.id === projectId);
}

export function savedProjectBriefInput(snapshot: Snapshot, notes: KnowledgeNote[]) {
  return briefInsightInput(snapshot.project.id, savedBrief(snapshot, notes)?.evidence ?? []);
}

// Only the version-filtered, public ledger can contribute material to another
// note. Keep author progress, a returned suggestion and acceptance separate.
function writingTasks(snapshot:Snapshot,records:ReturnType<typeof agentProjectRecords>,focus:ConversationFocus,note?:KnowledgeNote){
  const {ledger}=records;
  const terms=new Set(contextSearchTerms((focus.query||'').slice(0,600)));
  const work=note?.studio?.kind==='note'?note.studio.work:undefined;
  const linked=new Set(work?.owner?.project===snapshot.project.id && work.owner.sub===focus.sub && !work.intake?.pending
    ? work.intake?.linked : []);
  const intakes=new Map(ledger.notebook.taskIntakes?.map(row=>[row.taskId,row.report]));
  const handoffs=new Map(ledger.handoffs.map(h=>[h.artifactId,h.content.summary]));
  const accepted=new Map(ledger.artifacts.filter(a=>a.authority==='accepted')
    .map(a=>[a.key,writingExcerpt(handoffs.get(a.id)||a.summary,320)]));
  return Object.fromEntries(ledger.tasks.flatMap(t=>{
    if(!('inputs' in t)||t.archived||focus.sub&&t.subproject?.id!==focus.sub)return [];
    const reply=t.publicReply;
    const intake=!t.workItemId?intakes.get(t.taskId):undefined;
    const criteria=activeCriteria({criteria:t.criteria??[],reason:t.specReason},
      !t.workItemId?snapshot.tasks[t.taskId]?.brief?.criteria:undefined,intake?.criteria)
      .filter(c=>!isDefaultAcceptanceCriterion(c)).map(requirementText).filter(Boolean);
    const cards=t.criterionNotes;
    const standards=criteria.filter(c=>!cards?.some(card=>card.original===c));
    const plan=requirementText(t.approach??intake?.acceptancePlan);
    const delivery=requirementText(t.delivery??intake?.deliverable);
    const background=requirementText(t.background);
    const related=linked.has(t.taskId)||!!focus.noteId&&t.inputs?.some(i=>i.sourceNoteId===focus.noteId);
    const matches=(value:string)=>!!terms.size&&contextSearchTerms(value).some(x=>terms.has(x));
    const matched=matches(t.title)||criteria.some(matches)||!!cards?.some(card=>
      matches([card.title,card.summary,card.detail,...card.tags??[]].filter(Boolean).join(' ')));
    const requirements=cards?.length||standards.length||plan||delivery||background ? {
      cards,standards:standards.length?standards:undefined,plan:plan||undefined,delivery:delivery||undefined,background:background||undefined,
    }:undefined;
    let answer=writingExcerpt(reply?.excerpt,matched?420:240);
    // An explicit question may need the checklist after the overview. Only
    // expand the exact visible revision, never an older or withheld round.
    if(matched&&reply?.excerpt.endsWith('…')){
      const session=snapshot.sessions[reply.sessionId];
      const round=session?.taskId===t.taskId&&session?.runtime?.runId===reply.runId?
        session.rounds.find(r=>r.id===reply.roundId&&r.at===reply.at):undefined;
      const text=round&&hashText(round.reply)===reply.hash?writingExcerpt(round.reply,round.reply.length,'details'):undefined;
      answer=text&&text.length>1200?text.slice(0,700)+' …（中段省略）… '+text.slice(-480):text;
    }
    return [[t.key,{
      ...(related&&{linked:true}),
      ...(requirements&&{requirements}),
      ...(matched&&{matched:true}),
      ...(answer&&{answer,confirmed:!!reply?.confirmed}),
      ...(t.accepted&&{accepted:accepted.get(t.key)}),
    }]];
  }));
}

/** Read-only preview. The browser has no native sync job. Resolve ownership
 * globally and rebuild from source just as a fresh project discussion does. */
export function previewProjectMemory(snapshot:Snapshot,projects:Snapshot[],notes:KnowledgeNote[]){
  const id=snapshot.project.id;
  const todoUpdates=projectTodoUpdates(projects,notes).get(id);
  const current={...snapshot,project:{...snapshot.project,notebookMemory:{quotes:[],discussions:[],todoUpdates}}};
  return {...current,project:{...current.project,notebookMemory:projectDiscussionRecords(id,notes,current)}};
}

/** The question ranks a transient view only. It never rewrites the saved project index. */
export function savedProjectDiscussion(snapshot: Snapshot, notes: KnowledgeNote[], _query?: string, focus?:ConversationFocus) {
  const {id,name} = snapshot.project;
  const notebook = projectDiscussionRecords(id, notes, snapshot, focus);
  if(focus&&notebook.deliverables)notebook.deliverables=selectDeliverables(notebook.deliverables,focus);
  const memory = buildProjectRelayMemory(snapshot,id,notebook);
  const records=agentProjectRecords(memory);
  // Only ordinary scoped writing uses the compact packet. Other callers
  // already receive the filtered ledger, and trips have a separate boundary.
  const recentProgress=focus?projectProgressRecall(records.ledger,focus,snapshot.project.timeZone,
    records.blackboard.confirmedDecisions?.filter(d=>!d.taskKey).map(d=>d.text)):undefined;
  const liveNoteIds = new Set(notes.filter(note => !note.archivedAt).map(note => note.id));
  const sourceNoteIds = [...new Set([
    ...(recentProgress?recentProgress.flatMap(row=>row.source.note?[row.source.note]:[]):
      (notebook.todoUpdates??[]).flatMap(row=>row.noteId?[row.noteId]:[])),
    ...(memory.ledger.recentNoteReplies ?? []).map(row=>row.sourceNoteId),
    ...(notebook.projectPlan?.sourceNoteIds ?? []),
    ...(notebook.savedFlights ?? []).flatMap(row=>row.noteId ? [row.noteId] : []),
    ...(notebook.analysis ? [notebook.analysis.noteId] : []),
    ...(notebook.deliverables??[]).map(row=>row.noteId),
    ...(notebook.conversations??[]).map(row=>row.noteId),
    ...(notebook.chat ?? []).map(row => row.noteId),
    ...notebook.quotes.map(row => row.noteId),
    ...notebook.discussions.flatMap(row => [row.noteId, ...(row.attachmentRefs ?? []).map(ref => ref.noteId),
      ...(row.references ?? []).flatMap(ref => ref.kind === 'passage' ? [ref.noteId] : [])]),
  ])].filter(id => liveNoteIds.has(id));
  return { id,name,...records,sourceNoteIds,...(recentProgress?.length&&{recentProgress}),
    ...focus?.noteId&&{writingTasks:writingTasks(snapshot,records,focus,notes.find(n=>n.id===focus.noteId&&!n.archivedAt))} };
}
