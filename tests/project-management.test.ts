import assert from 'node:assert/strict';
import {LocalWorkdeckDataSource} from '../src/data/repository';
import {noteTaskKey} from '../src/data/noteTaskSource';
import {emptyKnowledge} from '../src/data/knowledgeNotes';
import {managementOverview} from '../src/data/projections/projectManagement';
import {outcomeGuideSources,outcomeGuideRequest,readOutcomeGuide} from '../src/data/outcomeGuide';
import {changedOutcomeProjects} from '../src/data/projectOutcome';
import {settleTask} from '../src/data/taskDisposition';
import {suggestOutcomeTemplate} from '../src/data/outcomeNoteTemplate';

const memory=new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:(k:string)=>memory.get(k)??null,setItem:(k:string,v:string)=>{memory.set(k,v);},removeItem:(k:string)=>memory.delete(k),
}});
(async()=>{
  assert.equal(suggestOutcomeTemplate('展览','根据手头资料做项目进程跟踪并持续更新'),'management');
  assert.equal(suggestOutcomeTemplate('住宿安排','不要跟踪项目进度'),undefined);
  assert.equal(suggestOutcomeTemplate('旅行计划','准备旅游攻略'),'travel');
  const library=emptyKnowledge();
  const at='2026-11-30T10:00:00.000Z',text='核对展品清单';
  const row={id:'check',text,dueAt:at,createdAt:at,lineIndex:0};
  library.notes.push({id:'log',title:'当天日程',body:'日记私有正文',createdAt:at,updatedAt:at,revision:1,history:[],attachments:[],expansions:[],
    todos:[row,{...row,id:'other',lineIndex:1,progress:[{id:'private',at,text:'无关个人日程'}]}]});
  const api=new LocalWorkdeckDataSource();
  const id=(await api.createProject({name:'展览计划',description:'跟踪布展进度',outcomeNoteTemplate:'management'})).projectId!;
  const created=await api.createTaskWithAttachments(text,[],id,{key:noteTaskKey('log',0,text),title:'当天日程',
    sourceDueAt:at,noteSource:{noteId:'log',todoId:'check',lineIndex:0},organization:{expectedRevision:0,name:'清单',personal:true}});
  assert(created.ok,created.message);
  const get=async()=> (await api.getProjectSnapshot(id))!;
  const snapshot=await get();
  const projects=new Map([[id,snapshot]]);
  const initial=outcomeGuideSources(snapshot,library);
  const changed=structuredClone(library);
  changed.notes[0].body+='新的日记内容';
  changed.notes[0].todos![1].progress![0].text='修改无关个人日程';
  assert.deepEqual(changedOutcomeProjects(library,changed,new Map(),projects),[]);
  assert.equal(outcomeGuideSources(snapshot,changed).sourceKey,initial.sourceKey);
  const progress='修订了清单中两处错误';
  changed.notes[0].todos![0].progress=[{id:'fix',text:progress,at}];
  assert.deepEqual(changedOutcomeProjects(library,changed,new Map(),projects),[id]);
  const model=managementOverview(snapshot,changed);
  assert.deepEqual([model.rows.length,model.info.completed,model.rows[0].latest?.text,model.groups[0].name],[1,0,progress,'清单']);
  const input=outcomeGuideSources(snapshot,changed);
  assert.notEqual(input.sourceKey,initial.sourceKey);
  assert.equal(input.fixedTemplate,'management');
  const request=outcomeGuideRequest(snapshot.project,input,[{sourceId:'S1',name:'初稿.md',status:'partial',text:'从 36 件减到 34 件'}]);
  assert.deepEqual(request.outputSchema.properties.template.enum,['management']);
  assert.match(request.prompt,/从 36 件减到 34 件/);
  assert.match(request.prompt,/修订了清单中两处错误/);
  assert.doesNotMatch(request.prompt,/个人日程|日记私有|新的日记/);
  const output={template:'management',title:'阶段进度',body:'清单中两处错误已被修订 [S2]',sourceIds:['S2']};
  assert.equal(readOutcomeGuide(output,'report',input).sources[0].taskId,created.taskId);
  assert.throws(()=>readOutcomeGuide({...output,body:'未经核对 [S42]'},'report',input),/不存在/);
  assert.throws(()=>readOutcomeGuide({...output,template:'notebook'},'report',input),/格式/);
  await settleTask(api,snapshot,created.taskId!,'complete');
  const done=await get();
  assert.equal(managementOverview(done,changed).info.completed,1);
  assert.notEqual(outcomeGuideSources(done,changed).sourceKey,input.sourceKey);
  await settleTask(api,done,created.taskId!,'reopen');
  await settleTask(api,await get(),created.taskId!,'discard');
  assert.equal(managementOverview(await get(),changed).info.total,0);
  console.log('Project management tracks only linked data, refreshes on explicit updates and checks citations');
})().catch(error=>{console.error(error);process.exitCode=1;});
