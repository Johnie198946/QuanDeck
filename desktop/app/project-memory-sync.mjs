import { execFile } from 'node:child_process';
import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execute = promisify(execFile);

// Read repository metadata only. Never forward authentication, query parameters or local remotes.
export function githubRepository(value) {
  if (typeof value !== 'string') return;
  const address = value.trim().replace(/^git@github\.com:/i, 'https://github.com/');
  let url;
  try { url = new URL(address); } catch { return; }
  if (!['https:', 'ssh:', 'git:'].includes(url.protocol) || url.hostname.toLowerCase() !== 'github.com') return;
  const match = /^\/([\w.-]+)\/([\w.-]+)\/?$/.exec(url.pathname);
  if (!match) return;
  const name = match[2].replace(/\.git$/i, '');
  if (name && name !== '.' && name !== '..') return 'https://github.com/' + match[1] + '/' + name;
}

export async function readSelectedGitOrigin(sourceDirectory) {
  if (!sourceDirectory) return;
  let repositoryUrl;
  try {
    const marker = await lstat(join(sourceDirectory, '.git'));
    if (marker.isDirectory() || marker.isFile()) {
      const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
      const {stdout} = await execute('git', ['-C', sourceDirectory, 'config', '--local', '--no-includes', '--get', 'remote.origin.url'],
        {env, timeout: 2000, maxBuffer: 8192, windowsHide: true});
      repositoryUrl = githubRepository(stdout);
    }
  } catch { /* A plain directory or a repository with no origin still has a useful local address. */ }
  return repositoryUrl;
}

// Only explicit statements about the project repository or a push destination
// can establish this field. A link in a reference, artifact or Agent reply cannot.
const repoDeclaration = /(?:(?:本项目|当前项目|这个项目|本仓库|项目|代码|源码)(?:的)?\s*(?:git(?:hub)?\s*)?(?:仓库|项目|代码库|代码|源码)?(?:的)?\s*(?:地址|网址|URL)|(?:本项目|当前项目|项目|本仓库)(?:的)?\s*(?:github|仓库)|(?:github|代码)\s*仓库(?:地址)?|(?:推送|推到|上传|同步|push(?:\s+(?:this|the)\s+(?:project|code))?)(?:本项目|源码|代码|改动|本次修改)?\s*(?:到|至|上|to)?\s*(?:github|远端仓库|远程仓库|仓库)?|(?:this\s+)?project\s+repository(?:\s+url)?)\s*(?:为|是|在|is)?\s*[:：=]?\s*$/iu;
const foreignContext = /(?:参考|示例|举例|例如|比如|样例|镜像|教程|假设|第三方|不要|不应|禁止|切勿|不许|勿|不能|并非|不是|不要用|是否|如果|假如|可以考虑|example|reference|mirror|do not|don't|never|should we|if\s)/iu;
const addressPattern=/(?:https?:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)[\w.\-~/%#?&=+:@]+/giu;
function declaredAddresses(text) {
  if (typeof text!=='string') return [];
  const found=[];
  for (const match of text.matchAll(addressPattern)) {
    const before=text.slice(0,match.index).trimEnd().split(/[。，,！？!?；;\n]/u).at(-1) ?? '';
    const after=text.slice(match.index+match[0].length).split(/[。\n；;]/u)[0];
    if (!repoDeclaration.test(before) || foreignContext.test(before) || /^\s*(?:吗|么|[？?])/.test(after)) continue;
    const url=githubRepository(match[0].replace(/[.]+$/u,''));
    if (!url) continue;
    found.push(url);
    // A single instruction listing several repository targets is ambiguous.
    const rest=after.match(/^\s*(?:或(?:者)?|和|以及|、|or\b|and\b)\s*(\S+)/iu);
    if (rest) {
      const second=rest[1].match(addressPattern)?.[0];
      const other=second && githubRepository(second);
      if (other) found.push(other);
    }
  }
  return found;
}

function userRepositoryDeclarations(snapshot) {
  const byUrl=new Map();
  const collect=(text,kind,recordId)=>{
    if (!recordId) return;
    for (const url of declaredAddresses(text)) if (!byUrl.has(url)) byUrl.set(url,{kind,recordId});
  };
  for (const review of snapshot.collaboration?.reviews??[]) {
    if (['human','用户回复成果'].includes(review.reviewer)) collect(review.note,'human-review',review.id);
  }
  for (const task of Object.values(snapshot.tasks??{})) {
    for (const input of task.inputs??[]) {
      if (!input.autoReviewCheckpointId) collect(input.text,'task-input',input.id);
    }
    if (task.createdFrom?.type!=='suggestion') collect(task.originalTitle??task.title,'task',task.id);
  }
  if(snapshot.project.goalSource!=='selection')collect(snapshot.project.description,'project-description',snapshot.project.id);
  return byUrl;
}

export function projectMemoryLocations(snapshot,sourceDirectory,gitOrigin) {
  const previous=snapshot.project.memoryLocations;
  const declarations=userRepositoryDeclarations(snapshot);
  let repositoryUrl,repositorySource;
  if (declarations.size===1) {
    [[repositoryUrl,repositorySource]]=declarations;
  } else if (!declarations.size) {
    const current=githubRepository(gitOrigin);
    if (sourceDirectory && current) {
      repositoryUrl=current;
      repositorySource={kind:'git-origin',recordId:snapshot.project.id};
    } else if (sourceDirectory && previous?.sourceDirectory===sourceDirectory &&
        (!previous.repositorySource || previous.repositorySource.kind==='git-origin')) {
      repositoryUrl=githubRepository(previous.repositoryUrl);
      if (repositoryUrl) repositorySource={kind:'git-origin',recordId:snapshot.project.id};
    }
  }
  return sourceDirectory || repositoryUrl
    ? {...(sourceDirectory&&{sourceDirectory}), ...(repositoryUrl&&{repositoryUrl,repositorySource})}
    : undefined;
}

// Text edits outside a clipping must not rescan every collection on each save.
// Legacy clippings can recover formatting from expansions on their source note.
export function changedRecordProjects(before,after) {
  // An answer may cite a different note. A removed attachment, archived
  // source or pruned historical version must refresh its owning project too.
  const dependents=new Map();
  const collect=notes=>{
    const records=new Map();
    const add=(id,record)=>{
      if(!records.has(id))records.set(id,[]);
      records.get(id).push(record);
    };
    for(const note of notes) {
      if(note.archivedAt)continue;
      for(const quote of note.projectQuotes??[])add(quote.projectId,['quote',note.id,note.title,quote]);
      for(const answer of note.expansions??[]){
        const project=answer.discussionProjectId;
        if(!project)continue;
        add(project,['discussion',note.id,answer]);
        for(const ref of [...answer.memoryRefs??[],...answer.attachmentRefs??[]]){
          if(!ref.noteId)continue;
          if(!dependents.has(ref.noteId))dependents.set(ref.noteId,new Set());
          dependents.get(ref.noteId).add(project);
        }
      }
      const owner=note.studio?.kind==='note'&&note.studio.work?.owner?.project;
      if(owner){
        const {production,intake}=note.studio.work;
        add(owner,[note.id,note.studio.work.owner,intake?.linked,intake?.origin?.request||note.studio.seed,
          production?.version,production?.scope,production?.brief,production?.editions?.map(e=>[e.scope,e.at,e.revision,e.format,e.briefVersion]),note.studio.work.intake?.origin,!!note.studio.work.intake?.pending,
          (note.studio.turns||[]).map(t=>[t.id,t.at,t.mode,!!t.reference,!!t.workspace,t.work?.owner,t.work?.refs,t.work?.action,!!t.work?.guided,!!t.work?.remarks?.length,!!t.work?.feedback,t.imageCount,!!t.direct,
            t.memoryScope,t.memoryOmitted,t.question,t.result?.at,
            t.result?.work?.answer,t.result?.shape?.answer,t.result?.work?.issue,t.feedback,!!t.error,!!t.stopped,!!t.dismissed])]);
      }
      if(!note.records?.length)continue;
      const ids=new Set(note.records.map(record=>record.project?.id).filter(Boolean));
      for(const id of ids){
        const selected=note.records.filter(record=>record.project?.id===id);
        const restore=selected.some(record=>!record.answerSnapshot && !record.receiptSource && record.origin!=='project');
        add(id,[note.id,selected,restore?note.expansions:undefined]);
      }
    }
    return records;
  };
  const previous=collect(before), next=collect(after);
  const changed=new Set();
  for(const id of new Set([...previous.keys(),...next.keys()])){
    if(JSON.stringify(previous.get(id))!==JSON.stringify(next.get(id)))changed.add(id);
  }
  if(dependents.size){
    const sources=notes=>new Map(notes.filter(n=>!n.archivedAt&&dependents.has(n.id)).map(n=>[n.id,n]));
    const old=sources(before),current=sources(after);
    for(const [id,owners] of dependents){
      const a=old.get(id),b=current.get(id);
      if(a===b||a&&b&&a.revision===b.revision&&a.body===b.body&&
        JSON.stringify(a.history)===JSON.stringify(b.history)&&JSON.stringify(a.attachments)===JSON.stringify(b.attachments))continue;
      for(const owner of owners)changed.add(owner);
    }
  }
  return changed;
}

// Limit projection writes to the owner of an edited or removed project analysis.
export function changedAnalysisNotes(before, after) {
  const analyses = rows => new Map(rows.filter(note => !note.archivedAt && note.id.startsWith('project-analysis-'))
    .map(note => [note.id, note]));
  const previous = analyses(before), next = analyses(after);
  const changed = new Set();
  for (const id of new Set([...previous.keys(), ...next.keys()])) {
    const a = previous.get(id), b = next.get(id);
    if (a?.body !== b?.body || a?.revision !== b?.revision ||
        JSON.stringify(a?.projectAnalysisChat) !== JSON.stringify(b?.projectAnalysisChat) ||
        JSON.stringify(a?.projectFlights) !== JSON.stringify(b?.projectFlights) ||
        ['projectOutcome','projectOutcomeDraft','projectGuideEdits','collectionReview','collectionChoices','collectionEdits',
          'projectCollectedReplies','projectCollectionNames','projectCriteriaCards','projectTaskBriefs'].some(key=>JSON.stringify(a?.[key])!==JSON.stringify(b?.[key])) ||
        JSON.stringify(a?.projectTripPlan) !== JSON.stringify(b?.projectTripPlan) ||
        JSON.stringify(a?.projectTaskIntakes) !== JSON.stringify(b?.projectTaskIntakes)) changed.add(id);
  }
  return changed;
}

// The note library owns the source records. Replacing the scoped projection also propagates deletions.
export function syncNotebookMemory(snapshot, notes, projectDiscussionRecords, mutate) {
  const {id, notebookMemory} = snapshot.project;
  const records = projectDiscussionRecords(id, notes, snapshot);
  const next = records.taskRequirements || records.deliverables?.length || records.conversations?.length || records.quotes.length || records.discussions.length || records.chat?.length || records.analysis || records.savedFlights?.length || records.projectPlan || records.taskIntakes?.length || records.todoUpdates?.length || records.appointments?.length ? records : undefined;
  if (JSON.stringify(notebookMemory) === JSON.stringify(next)) return;
  mutate(id, draft => {
    if (next) draft.project.notebookMemory = next;
    else delete draft.project.notebookMemory;
  });
}

// Note typing and cover edits do not invalidate task progress.
export function changedTodoProgress(before,after) {
  const progress=notes=>JSON.stringify(notes.flatMap(note=>note.archivedAt ? [] :
    (note.todos??[]).flatMap(todo=>todo.progress?.length||todo.association ? [[note.id,todo.id,todo.association,todo.associationRevision,todo.dueAt,todo.dayEnd,todo.reservedMinutes,
      todo.scheduleTitle??todo.text,!!todo.completedAt,todo.progress]] : [])));
  return progress(before)!==progress(after);
}
