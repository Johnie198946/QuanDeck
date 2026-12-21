import assert from 'node:assert/strict';
import {blankNote} from '../src/components/knowledge/noteDraft';
import {attachDirectNoteReply} from '../src/data/directNoteReply';
import type {StudioRequest,StudioResult,StudioTurn} from '../src/data/travelStudio';

const note=blankNote('personal');
const request:StudioRequest={noteId:note.id,requestId:'pending',mode:'note',direct:true,revision:1,question:'  继续写  '};
const question:StudioTurn={mode:'note',direct:true,id:request.requestId,at:note.createdAt,question:request.question,memoryScope:''};
const failed={...question,id:'earlier',error:'原提问未发送'};
note.body='保留笔记正文';
note.studio={kind:'note',turns:[failed,question],seed:note.body,clips:[],favorites:[]};
const answer='原会话的回复';
const reply:StudioResult={mode:'note',noteId:note.id,revision:1,requestId:question.id,sourceIds:[note.id+'@1'],
  at:new Date(Date.now()+1000).toISOString(),stats:[],raw:answer,shape:{answer,title:'',area:'',document:'',
    assumptions:[],check:[],sources:[],places:[],profiles:[],start:'',days:[],legs:[],flights:[],tables:[]}};
const admitted=structuredClone(note);
for(const change of [{archivedAt:note.createdAt},{revision:0},{id:'other'},{specProjectId:'other'}])
  assert.equal(attachDirectNoteReply({...note,...change},request,reply,admitted),false);
for(const change of [{stopped:true},{error:'未发送'},{dismissed:true},{direct:false},{question:question.question.trim()},
  {id:'other'},{at:'different'},{memoryScope:'other'},{candidates:reply}]){
  const studio={...note.studio,turns:[failed,{...question,...change}]};
  assert.equal(attachDirectNoteReply({...note,studio},request,reply,admitted),false);
}
for(const change of [{noteId:'other'},{sourceIds:[]},{sourceIds:[note.id+'@1','other@1']},{requestId:'earlier'},
  {raw:'不一致'},{revision:2}])
  assert.equal(attachDirectNoteReply(note,request,{...reply,...change},admitted),false);
assert.equal(attachDirectNoteReply(note,request,reply,{...admitted,revision:2}),false);
assert.equal(attachDirectNoteReply({...note,studio:{...note.studio,membershipRevision:1}},request,reply,admitted),false);
assert.equal(attachDirectNoteReply({...note,studio:{...note.studio,work:{owner:{project:'other'},refs:[]}}},request,reply,admitted),false);
assert.deepEqual(note,admitted);
const edited={...structuredClone(note),body:'输入期间的改动',revision:2};
assert.equal(attachDirectNoteReply(edited,request,reply,admitted),true);
assert.equal(edited.body,'输入期间的改动');
assert.equal(edited.revision,2);
assert.equal(edited.studio!.turns[1].result?.revision,1);
assert.equal(attachDirectNoteReply(note,request,reply,admitted),true);
assert.equal(attachDirectNoteReply(note,request,reply,admitted),false);
const unchanged=structuredClone(admitted);
unchanged.studio!.turns[1].result=reply;
unchanged.updatedAt=reply.at;
assert.deepEqual(note,unchanged);
