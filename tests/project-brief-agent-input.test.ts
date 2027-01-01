import assert from 'node:assert/strict';
import type { KnowledgeNote } from '../src/data/knowledgeNotes';
import { savedProjectBriefInput } from '../src/data/projectBriefAgentInput';
import { briefInsightInput } from '../src/data/projectBriefInsight';
import { createEmptySnapshot } from '../src/data/projectStorage';

const projectId = 'gallery';
const snapshot = createEmptySnapshot({ id: projectId, name: '展览' });
const at = '2026-01-01T09:00:00Z';
const note: KnowledgeNote = { id: 'routes', title: '随手记', body: '缩短展签\n未归入项目的私事', createdAt: at,
  updatedAt: at, revision: 1, attachments: [], expansions: [], history: [], projectQuotes: [
    { id: 'filed', at, projectId, lineIndex: 0, text: '缩短展签' },
    { id: 'elsewhere', at, projectId: 'other', lineIndex: 1, text: '未归入项目的私事' },
  ] };
const unrelated = { ...note, id: 'unrelated', title: '不相关', projectQuotes: [] };
const input = savedProjectBriefInput(snapshot, [note, unrelated]);
assert.deepEqual(input.rows.map(row => row.text), ['缩短展签']);
assert.doesNotMatch(JSON.stringify(input.rows), /未归入项目的私事|不相关/);
assert.equal(savedProjectBriefInput(snapshot, [note]).evidenceKey, input.evidenceKey);
const removed = savedProjectBriefInput(snapshot, [{ ...note, projectQuotes: [] }]);
assert.notEqual(removed.evidenceKey, input.evidenceKey);
assert.equal(removed.availableCount, 0);

const tasks = Array.from({ length: 200 }, (_, i) => ({ id: 'task-' + i, kind: 'task', at, projectId, title: '任务', text: '进度'.repeat(5000) }));
const rare = { ...tasks[0], id: 'decision', kind: 'decision', at: '2025-01-01', text: '保留展签的原话' };
const bounded = briefInsightInput(projectId, [...tasks, rare]);
assert.equal(bounded.availableCount, 201);
assert.equal(bounded.rows.length, 24);
assert.ok(bounded.rows.some(row => row.id === rare.id));
assert.ok(bounded.rows.every(row => row.text.length <= 550));
assert.equal(briefInsightInput(projectId, [rare, ...tasks.reverse()]).evidenceKey, bounded.evidenceKey);

import { savedTaskBriefInput } from '../src/data/taskBrief';
const personal: KnowledgeNote = {...note, todos:[
  {id:'original',lineIndex:0,text:'追台卡',createdAt:at,dueAt:at,progress:[{id:'contact',at,text:'已收到样稿，再确认字号。'}]},
  {id:'follow',lineIndex:0,text:'确认字号',createdAt:at,dueAt:at,follows:{parentId:'original',progressId:'contact'}},
  {id:'unrelated',lineIndex:1,text:'不会发给这个任务的其他记录',createdAt:at,dueAt:at},
]};
const followKey = JSON.stringify([personal.id,'follow']);
const follow = savedTaskBriefInput(followKey,undefined,[personal]);
assert.ok(follow);
assert.match(JSON.stringify(follow.rows),/已收到样稿，再确认字号/);
assert.doesNotMatch(JSON.stringify(follow.rows),/未归入项目的私事|不会发给这个任务的其他记录/);
assert.equal(savedTaskBriefInput('missing',undefined,[personal]),undefined);
personal.todos![1].progress=[{id:'change',at,text:'字号已改大，准备交付。'}];
assert.notEqual(savedTaskBriefInput(followKey,undefined,[personal])?.revision,follow.revision);

import { savedProjectDiscussion } from '../src/data/projectBriefAgentInput';
const busyNote = {
  ...note,
  projectQuotes: [
    ...Array.from({length: 35}, (_, offset) => ({
      id: 'display-' + offset, at, projectId, lineIndex:0, text: '无关的展陈布置' + offset,
    })),
    {...note.projectQuotes![0], at:'2024-01-01', text:'日程审核要保留创建时间'},
    note.projectQuotes![1],
  ],
};
const projectDiscussion = savedProjectDiscussion(snapshot,[busyNote, unrelated], '你需要先设计好解决方案。日程里要保留审核进度和创建时间');
assert.equal(projectDiscussion.ledger.notebook.quotes.length,36);
assert.ok(projectDiscussion.ledger.notebook.quotes.some(row => row.text === '日程审核要保留创建时间'));
assert.deepEqual(projectDiscussion.sourceNoteIds,[busyNote.id]);
assert.doesNotMatch(JSON.stringify(projectDiscussion),/未归入项目的私事|不相关/);
assert.equal(savedProjectDiscussion(snapshot,[{...busyNote,archivedAt:at}], '日程').ledger.notebook.quotes.length,0);

import { agentProjectRecords, buildProjectRelayMemory, indexDiscussionNotes, projectDiscussionRecords, renderProjectRelayMemory } from '../src/data/projectRelayMemory';
import { ensureCollaboration } from '../src/data/collaboration';
const selection = {before:'PRIVATE_UNSELECTED',quote:'选中的说明',after:'PRIVATE_NEIGHBOUR',offset:0};
const expansion = {id:'answer',at,selection,question:'请作判断',answer:'Agent 对设计的建议',sourceIds:[],discussionProjectId:projectId};
const readFile = {path:'example.ts',startLine:2,endLine:5,sha256:'2'.repeat(64)};
const researchNote: KnowledgeNote = {...note, expansions:[
  {...expansion,evidenceReceipt:{version:2,quoteChars:5,beforeChars:0,afterChars:0,backgroundChars:0,referenceCount:0,
    attachments:[],promptVersion:'research-test',promptSha256:'3'.repeat(64),projectFileAccess:{available:true,listCalls:1,files:[readFile]}}},
  {...expansion,id:'second',discussionProjectId:'other',answer:'PRIVATE_ANSWER'},
]};
const stored = projectDiscussionRecords(projectId,[researchNote]);
const batch = indexDiscussionNotes([researchNote,{...researchNote,id:'archived',archivedAt:at}]);
assert.deepEqual(projectDiscussionRecords(projectId,batch),stored,'shared notes keep the individual quote and reply boundaries');
assert.deepEqual(projectDiscussionRecords('other',batch),projectDiscussionRecords('other',[researchNote]));
assert.deepEqual(projectDiscussionRecords('empty',batch),projectDiscussionRecords('empty',[]));
assert.deepEqual(stored.discussions.map(d => d.readFiles),[[readFile]]);
assert.doesNotMatch(JSON.stringify(stored),/PRIVATE_/);
snapshot.project.notebookMemory=stored;
snapshot.project.workspacePath='/example/work';
snapshot.project.memoryLocations={sourceDirectory:'/example/project',repositoryUrl:'https://github.com/example/test'};
const registerFile={id:'sample-file',type:'text/plain',size:8,name:'example.txt'};
snapshot.project.attachments=[registerFile];
const longInput = '用户明确的交接要求。'.repeat(180);
for(let i=0;i<24;i++){
  const id='work-'+i;
  snapshot.tasks[id]={id,title:'任务 '+i,manualLock:false,createdAt:at,completion:null,sessionIds:[],inputs:[{id:'input-'+i,at,text:longInput+i}]};
}
const collab=ensureCollaboration(snapshot);
collab.decisions.push({id:'pref-1',decisionId:'pref',revision:1,kind:'preference',authority:'confirmed',text:'用户明确要求简短',at,source:'human'});
const result = {id:'art-1',artifactId:'art',version:1,key:'work-0',title:'说明',body:'旧版结果保留摘要',hash:'hash',
  sourceIds:[],createdAt:at,observedAt:at,attachments:[registerFile]};
collab.artifacts.push(result);
collab.submissions.push({id:'submitted',at,actor:'agent',key:'work-0',artifactId:result.id,specRevision:1,unresolved:[],nextSteps:[]});
collab.tasks['work-0'].latestSubmissionId='submitted';
collab.tasks['work-0'].status='in_review';
collab.runs.old={id:'old',key:'work-0',executor:'agent',purpose:'execution',status:'succeeded',specRevision:1,
  claimEpoch:1,startedAt:at,lastHeartbeatAt:at,leaseExpiresAt:at,reservedTokens:0,actualTokens:null};
collab.tasks['work-0'].activeRunId='old';
collab.tasks['work-1'].status='paused';
collab.tasks['work-2'].archived=true;
collab.tasks['work-3'].status='cancelled';
snapshot.tasks['work-4'].manualClosure={at};
collab.tasks['work-5'].status='done';
collab.events.push({id:'event',sequence:42,type:'runtime_heartbeat',actor:'agent',at,detail:'PRIVATE_AUDIT'});
const relay=buildProjectRelayMemory(snapshot,projectId);
assert.equal(relay.ledger.tasks.length,24);
assert.equal(relay.blackboard.tasks.length,20);
assert.equal(relay.blackboard.tasks.find(t=>t.key==='work-0')?.next,'review_delivery');
assert.equal(relay.blackboard.tasks.find(t=>t.key==='work-1')?.state,'paused');
assert.ok(!('title' in relay.blackboard.tasks[0]));
assert.ok(relay.ledger.tasks.some(t=>t.inputs?.[0].text===longInput+'23'));
assert.equal(relay.ledger.humanPreferences[0].text,'用户明确要求简短');
assert.deepEqual(relay.ledger.files[0].location,{projectId,attachmentId:'sample-file'});
assert.deepEqual(relay.ledger.files[0].uses.map(u=>u.role),['project-input','output']);
assert.equal(relay.ledger.files.length,1);
assert.deepEqual(relay.ledger.notebook,stored);
assert.deepEqual(savedProjectDiscussion(snapshot,[researchNote],'完全不同的提问').ledger,agentProjectRecords(relay).ledger);
assert.equal(savedProjectDiscussion(snapshot,[researchNote]).ledger.executions,undefined);
assert.doesNotMatch(renderProjectRelayMemory(relay),/PRIVATE_/);
assert.throws(()=>buildProjectRelayMemory(snapshot,'other'),/关联项目/);
collab.tasks['work-0'].status='ready';
collab.reviews.push({id:'return',key:'work-0',at,submissionId:'submitted',reviewer:'human',verdict:'needs_changes',criteria:[],note:'请补正'});
const returned=buildProjectRelayMemory(snapshot,projectId).blackboard.tasks.find(t=>t.key==='work-0');
assert.equal(returned?.state,'changes_requested');
assert.equal(returned?.changeRequestRef,'return');
// Original desktop versions often returned files solely as Markdown. Index the declared locations
// and their purpose without attributing the bytes or an inspection to QuanDeck.
result.body = [
  '![查看实机预览](<gantt-start-time.png>)',
  '[查看源码补丁和回归测试](gantt-start-time.patch)',
  '![另一处同一预览](./gantt-start-time.png)',
  '[已登记说明](attachment:sample-file)',
  '`[例子](not-a-delivery.txt)`',
  '~~~md','[例子](not-a-delivery.pdf)','~~~',
].join('\n');
const fileLedger = buildProjectRelayMemory(snapshot,projectId).ledger;
const claims = fileLedger.files.filter(file => file.evidence === 'reported-only');
assert.equal(claims.length,2);
assert.deepEqual(claims.map(file => [file.category,file.location.address,file.uses[0].purpose,file.location.recordId,file.reportedBy]),[
  ['image','gantt-start-time.png','查看实机预览',result.id,'agent'],
  ['source-patch','gantt-start-time.patch','查看源码补丁和回归测试',result.id,'agent'],
]);
assert.equal(fileLedger.files.find(file=>file.id===registerFile.id)?.uses.find(use=>use.recordId===result.id)?.purpose,'已登记说明');
const referenceNote: KnowledgeNote={...unrelated,revision:3,body:'PRIVATE_CHANGED_SOURCE',
  attachments:[{...registerFile,id:'keep-id',name:'chosen.pdf',type:'application/pdf'},{...registerFile,id:'ignore',name:'PRIVATE_FILE.md'}],
  history:[{revision:2,at,title:'资料',body:'PRIVATE_PREFIX明确所选PRIVATE_SUFFIX'}]};
const withRefs: KnowledgeNote={...researchNote,expansions:[{...researchNote.expansions[0],
  memoryRefs:[{kind:'passage',noteId:referenceNote.id,revision:2,start:14,end:18}],
  attachmentRefs:[{noteId:referenceNote.id,revision:3,fileId:'keep-id'}]}]};
const referenced=savedProjectDiscussion(snapshot,[withRefs,referenceNote]);
const indexed = projectDiscussionRecords(projectId,indexDiscussionNotes([withRefs,referenceNote]),snapshot);
assert.deepEqual(indexed,projectDiscussionRecords(projectId,[withRefs,referenceNote],snapshot));
assert.doesNotMatch(JSON.stringify(indexed),/PRIVATE_/);
assert.equal(indexed.discussions[0].attachmentRefs?.[0].name,'chosen.pdf');
const withdrawn = indexDiscussionNotes([withRefs,{...referenceNote,archivedAt:at}]);
assert.deepEqual(projectDiscussionRecords(projectId,withdrawn,snapshot),projectDiscussionRecords(projectId,[withRefs],snapshot));
const passage=referenced.ledger.notebook.discussions[0].references?.[0];
assert.equal(passage?.kind === 'passage' && passage.text,'明确所选');
assert.equal(referenced.ledger.notebook.discussions[0].attachmentRefs?.[0].name,'chosen.pdf');
assert.equal(referenced.ledger.notebook.discussions[0].attachmentRefs?.[0].type,'application/pdf');
assert.ok(referenced.sourceNoteIds.includes(referenceNote.id));
assert.doesNotMatch(JSON.stringify(referenced),/PRIVATE_/);
const deletedRef=savedProjectDiscussion(snapshot,[withRefs]);
const lostPassage=deletedRef.ledger.notebook.discussions[0].references?.[0];
assert.equal(lostPassage?.kind === 'passage' && lostPassage.text,undefined);
assert.ok(!deletedRef.sourceNoteIds.includes(referenceNote.id));

// A new child gets the current saved conversation and confirmed work state.
// Retrying a stopped turn replaces its row; an unpublished draft never leaves its note.
import type { ChatNote } from '../src/data/projectChatRecords';
import { hashText } from '../src/data/contentHash';
import { dispatchProjectMemory } from '../src/data/collaboration';
import { projectRelayDocuments } from '../src/data/projectRelayDocuments';
const owner = 'project-analysis-' + hashText(projectId);
const projectChat: ChatNote = {...unrelated,id:owner,title:'项目分析',body:'已确认的项目分析',
  projectChatDraftMaterials:[{kind:'link',url:'https://example.invalid/private-draft'}],
  projectAnalysisChat:[
    {id:'one',attempt:'attempt1',at,status:'answered',question:'录入设计决定',reply:{source:'desktop',sourceConnectionId:'first',text:'完整保存的回答'}},
    {id:'two',attempt:'attempt2',at,status:'stopped',question:'第二问',partial:'回答尚未完成'},
  ]};
const foreignChat: ChatNote = {...projectChat,id:'project-analysis-' + hashText('elsewhere'),body:'FOREIGN_BODY',
  projectAnalysisChat:[{id:'another',attempt:'other',at,status:'working',question:'FOREIGN_QUESTION'}]};
const packet = savedProjectDiscussion(snapshot,[projectChat,foreignChat]);
assert.deepEqual(packet.sourceNoteIds,[owner]);
assert.equal(packet.ledger.notebook.chat?.[0].answer,'完整保存的回答');
assert.equal(packet.ledger.notebook.chat?.length,1);
assert.doesNotMatch(JSON.stringify(packet),/回答尚未完成/);
assert.equal(projectDiscussionRecords(projectId,[projectChat]).chat?.[1].partial,'回答尚未完成');
assert.doesNotMatch(JSON.stringify(packet),/FOREIGN_|private-draft/);
projectChat.projectAnalysisChat![1]={id:'two',attempt:'retry',at,status:'answered',question:'第二问',
  reply:{source:'desktop',sourceConnectionId:'first',text:'完成的新答复',revision:{baseHash:'base',markdown:'提出的修订'}}};
snapshot.project.notebookMemory = projectDiscussionRecords(projectId,[projectChat,foreignChat]);
assert.equal(snapshot.project.notebookMemory.chat?.length,2);
const childMemory = dispatchProjectMemory(snapshot);
assert.match(childMemory,/完成的新答复/);
assert.match(childMemory,/已确认的项目分析/);
assert.match(childMemory,/提出的修订/);
assert.doesNotMatch(childMemory,/回答尚未完成|FOREIGN_|private-draft/);
assert.equal(projectDiscussionRecords(projectId,[{...projectChat,archivedAt:at},foreignChat]).chat,undefined);
const originalAnalysis = {background:'用户提供的来源', acceptancePlan:'依次核对产出',
  criteria:['新增核对项'], steps:[{title:'提取',action:'筛选必需条目',output:'要点清单'}], conclusion:'先整理资料，再核对清单。'};
projectChat.projectTaskIntakes = {'work-0':{status:'ready',attempt:'report-one',at,report:originalAnalysis,
  existingCriteria:['既有标准'],taskTitle:'整理资料',boardId:'generated-workflow',sessionId:'PRIVATE_AGENT_SESSION'}};
foreignChat.projectTaskIntakes = {'foreign-task':{status:'failed',attempt:'elsewhere',at,error:'FOREIGN_ANALYSIS'}};
snapshot.project.notebookMemory = projectDiscussionRecords(projectId,[projectChat,foreignChat]);
const intakeMemory = buildProjectRelayMemory(snapshot,projectId), documents=projectRelayDocuments(intakeMemory);
assert.deepEqual(intakeMemory.ledger.notebook.taskIntakes?.[0].report, originalAnalysis);
assert.deepEqual(intakeMemory.ledger.notebook.taskIntakes?.[0].existingCriteria,['既有标准']);
assert.equal(intakeMemory.blackboard.tasks.find(task=>task.key==='work-0')?.intakeAnalysis?.generatedBoardId,'generated-workflow');
assert.match(documents.ledger,/依次核对产出/);
assert.match(documents.blackboard,/先整理资料，再核对清单/);
assert.doesNotMatch(JSON.stringify(intakeMemory),/PRIVATE_AGENT_SESSION|FOREIGN_ANALYSIS/);
delete projectChat.projectTaskIntakes;
snapshot.project.notebookMemory = projectDiscussionRecords(projectId,[projectChat]);

collab.decisions.push({id:'revision1',decisionId:'onlyCurrent',revision:1,text:'已撤销的约定',kind:'constraint',authority:'confirmed',at,source:'human'},
  {id:'revision2',decisionId:'onlyCurrent',revision:2,text:'已撤销的约定',kind:'constraint',authority:'withdrawn',at,source:'human'},
  {id:'revision3',decisionId:'activeDecision',revision:1,text:'只做黑色图标',kind:'constraint',authority:'confirmed',at,source:'human'});
collab.checkpoints.push({id:'check',runId:'run',key:'work-0',at,completed:['已更新图标'],remaining:['核对窗口'],note:'已导出'});
const board=projectRelayDocuments(buildProjectRelayMemory(snapshot,projectId)).blackboard;
assert.match(board,/只做黑色图标/);
assert.match(board,/已更新图标/);
assert.match(board,/核对窗口/);
assert.doesNotMatch(board,/已撤销的约定|完整保存的回答/);
