import assert from 'node:assert/strict';
import {emptyKnowledge,type KnowledgeLibrary,type KnowledgeNote} from '../src/data/knowledgeNotes';
import {newStudio} from '../src/data/studioStore';
import {tripOperationContext} from '../src/data/tripOperations';
import {tripOwner} from '../src/data/tripContinuity';
import {checkFocus,checkedRows,flightChecks,venueChecks,tripFindings,findingLead,findingSummary,findingStatus,rideChecks,primaryFinding,findingSource} from '../src/data/tripRecheck';
import {hoursChange,placeCheck} from '../src/data/projections/placeCheck';
import {tripUpdates,unreadTripCount} from '../src/data/projections/tripUpdates';
import {studioPlaces,type StudioResult,type StudioTurn} from '../src/data/travelStudio';
import {analysisNoteId} from '../src/data/projectAnalysisIdentity';
import {referenceTripMaterials,unlinkTripMaterial} from '../src/data/tripReferences';
import {resolveTripMaterial,tripProjectMaterials} from '../src/data/projections/tripProjectMaterials';
import type {Snapshot} from '../src/data/types';

const at='2030-04-03T02:00:00Z';
const note=(id:string):KnowledgeNote=>({id,title:'海岸',body:'私人正文',revision:1,createdAt:at,updatedAt:at,
  attachments:[],expansions:[],history:[]});
const travel=():KnowledgeNote=>({...note('trip'),studio:{...newStudio('私人需求',true),work:{owner:{project:'bay'},refs:[]},
  trip:{destination:'海岸',days:2,when:'下月',companions:'私人同行人'}}});
const receipt=(requestId:string):StudioResult=>({mode:'consult',noteId:'trip',requestId,revision:1,sourceIds:['trip@1'],stats:[],raw:'',at,
  shape:{answer:'仅核对公开资料',check:[],sources:[['s','开放信息','https://example.org/park']],title:'',area:'',document:'',assumptions:[],
    places:[],profiles:[],start:'',days:[],legs:[],flights:[],tables:[]}});
{
  const n=travel(),s=n.studio!,result=receipt('seed');
  for(let i=0;i<8;i++){
    const id='p'+i;
    result.shape.places.push([id,'灯塔'+i,'北岸','景点','看海','','',null,null,'','']);
    result.shape.profiles.push({id,address:'码头路'+i,intro:'私人介绍',history:'',play:'',season:'',hours:'08:00–16:00',fee:'免费',transport:'',booking:'',tips:'',sources:'',photos:[],links:[]});
  }
  s.turns.push({id:'seed',at,mode:'consult',question:'私人提问',result});
  const places=studioPlaces(s);
  const rows=venueChecks(places,'explore');
  const focus=checkFocus('explore',rows);
  const t:StudioTurn={id:'check',at,mode:'consult',question:'核对地点',tripOwner:tripOwner(s),updateView:'explore',
    basedOnPlan:0,basedOnBrief:0,operation:{kind:'facts',placeOnly:true,focus}};
  s.turns.push(t);
  const context=tripOperationContext(n,t);
  assert.equal(focus.keys.length,6);
  assert.ok(context.includes(rows[0].name));
  assert.ok(!context.includes(rows[6].name));
  assert.doesNotMatch(context,/私人|bay|https|seed/);
  assert.throws(()=>checkedRows(n,{...focus,keys:[focus.keys[0],focus.keys[0]]}));
  assert.throws(()=>checkedRows(n,{...focus,scope:'saved'}));
  assert.throws(()=>checkedRows(n,{...focus,keys:[...focus.keys].reverse()}));
  assert.equal(venueChecks([{...places[0],point:{...places[0].point,personalPin:true}}],'explore').length,0);
  const r=receipt('check');
  r.raw=JSON.stringify({facts:[[1,'营业时间','08:00–17:00','s'],[1,'费用','免费','s'],[1,'预约','请预约','missing'],
    [2,'费用','100 元','s'],[2,'费用','110 元','s'],[3,'费用','待核实','s'],[4,'费用','0 元','bad'],[9,'预约','超出','s']]});
  r.shape.sources.push(['bad','私有链接','https://127.0.0.1/']);
  t.findings=tripFindings(n,t,r);
  assert.equal(t.findings.length,24);
  assert.deepEqual(t.findings.slice(0,3).map(findingStatus),['different','same','pending']);
  assert.ok(t.findings.slice(3).every(f=>findingStatus(f)==='pending'));
  assert.equal(unreadTripCount(n),0);
  t.result=r;
  const hours=t.findings[0];
  const opening={...hours,value:'09:00–17:00'};
  assert.equal(primaryFinding(t.findings),hours);
  assert.equal(placeCheck(t,hours).title,'关门时间推迟 1 小时');
  assert.deepEqual(hoursChange(opening),{from:480,to:540,text:'营业时间推迟 1 小时'});
  assert.deepEqual(hoursChange({...opening,value:'8:30 至 16:00'}),{from:480,to:510,text:'开门时间推迟 30 分钟'});
  assert.deepEqual(hoursChange({...opening,value:'08:00-14:40'}),{from:960,to:880,text:'关门时间提前 1 小时 20 分钟'});
  for(const value of ['','未知','8:00～16:00','08:00 至 16:00','22:30–02:00','9:00–24:00','9:60–16:00','仅周六 09:00–17:00',
    '10:00-12:00、13:00-14:00','09:00–15:00','08:00–08:00','10:00-14:00（节假日除外）']){
    assert.equal(hoursChange({...opening,value}),undefined,value);
  }
  assert.equal(hoursChange({...opening,field:'费用'}),undefined);
  assert.equal(placeCheck(t,{...opening,source:'bad'}).shift,undefined);
  assert.equal(findingSource(t,{...opening,source:'bad'}),undefined);
  assert.equal(findingSource({...t,result:{...r,shape:{...r.shape,sources:[...r.shape.sources,r.shape.sources[0]]}}},hours),undefined);
  const expanded=placeCheck(t,{...opening,before:''});
  assert.equal(expanded.title,'补充了营业时间');
  assert.equal(expanded.shift,undefined);
  assert.equal(placeCheck({...t,findings:t.findings.slice(2)}).tone,'pending');
  assert.equal(placeCheck({...t,findings:[t.findings[1]]}).tone,'same');
  assert.equal(unreadTripCount(n),1);
  n.readReceiptIds=[tripUpdates(n)[0].id];
  assert.equal(unreadTripCount(n),0);
  const retry={...t,id:'retry',result:undefined,findings:undefined};
  s.turns.push(retry);
  const repeat=tripFindings(n,retry,{...r,requestId:retry.id});
  assert.equal(findingStatus(repeat[0]),'same');
  assert.equal(primaryFinding(repeat),repeat[0]);
  assert.equal(placeCheck({...t,findings:repeat},repeat[0]).title,'营业时间与原记录不同');
  assert.equal(placeCheck({...t,findings:repeat},repeat[0]).shift,undefined);
  assert.equal(primaryFinding([repeat[1],repeat[0],hours]),hours);
  assert.match(findingLead(repeat),/08:00–17:00（原记录 08:00–16:00）/);
  assert.doesNotMatch(findingLead(repeat),/→/);
  assert.match(findingSummary(repeat),/2 项与上次一致/);
  assert.match(findingSummary(t.findings),/1 项一致/);
  assert.equal(findingLead([repeat[1]]),'');
  assert.ok(tripFindings(n,retry,{...receipt('retry'),raw:'查不到'}).every(f=>!f.value));
  result.shape.profiles[0].hours='新时间';
  assert.throws(()=>tripFindings(n,retry,receipt('retry')),/变化/);
  s.membershipRevision=1;
  assert.deepEqual(tripUpdates(n),[]);
  const flight=receipt('air');
  flight.shape.flights=[['飞行','AT001','北岸','南岸','2030-05-03','10:00','11:30','两人往返 5555 元','s']];
  const air=flightChecks(flight);
  assert.deepEqual(air[0].fields,{出发:'10:00',抵达:'11:30'});
  assert.doesNotMatch(JSON.stringify(air),/5555/);
  assert.equal(rideChecks([{result:r,index:0,day:1,leg:['10:00','11:00','train','快线','A','B','私人备注','','','dated','30 元',''],old:undefined}],'2030-09-01')[0].area,'2030-09-02 · A · B');
}

async function references(){
  const trip=travel(),root=note(analysisNoteId('bay'));
  const project={id:'bay',name:'海湾'};
  const snapshot={project,tasks:{}} as Snapshot;
  const api={listProjects:async()=>[snapshot]};
  root.records=[{id:'a',origin:'project',project,title:'灯塔',body:'渡船 10:00',createdAt:at},
    {id:'b',origin:'project',project,title:'票据',body:'',createdAt:at,attachments:[
      {id:'pdf',name:'票据.pdf',size:40,type:'application/pdf',sha256:'a'.repeat(64)},
      {id:'tool',name:'tool.exe',size:90,type:'application/octet-stream'}]}];
  const l={...emptyKnowledge(),notes:[trip,root]};
  const rows=[...tripProjectMaterials(l,trip,snapshot).values()];
  assert.equal(rows.length,2);
  assert.equal(tripProjectMaterials(l,trip,{...snapshot,project:{...snapshot.project,id:'elsewhere'}}).size,0);
  const pdf=rows.find(r=>r.file)!,text=rows.find(r=>!r.file)!;
  root.records[1].attachments![0].sha256='b'.repeat(64);
  assert.throws(()=>resolveTripMaterial(l,trip,snapshot,pdf.ref));
  root.records[1].attachments![0].sha256='a'.repeat(64);
  let raw=JSON.stringify(l),concurrent=true;
  const read=():KnowledgeLibrary=>JSON.parse(raw);
  const bridge={readKnowledge:async()=>raw,compareKnowledge:async(before:string,after:string)=>{
    if(concurrent){
      concurrent=false;
      const edit=read();
      edit.notes[1].records![0].body='渡船 10:30';
      raw=JSON.stringify(edit);
      return false;
    }
    if(raw!==before)return false;
    raw=after;return true;
  }};
  Object.defineProperty(globalThis,'window',{value:Object.assign(new EventTarget(),{quandeckDesktop:bridge})});
  await assert.rejects(referenceTripMaterials(api,trip.id,[pdf.ref,text.ref]),/更新/);
  assert.equal(read().notes[0].studio?.collected?.length??0,0);
  assert.equal(await referenceTripMaterials(api,trip.id,[pdf.ref,pdf.ref]),1);
  assert.equal(await referenceTripMaterials(api,trip.id,[pdf.ref]),0);
  const saved=read().notes[0];
  assert.equal(saved.attachments.length,0);
  assert.doesNotMatch(JSON.stringify(saved),/渡船|票据/);
  const pin=saved.studio!.collected![0];
  assert.equal(pin.projectRef?.fileId,'pdf');
  await unlinkTripMaterial(trip.id,pin);
  assert.equal(read().notes[0].studio?.collected?.length,0);
  assert.deepEqual(read().notes[1].records![1],root.records[1]);
  console.log('Trip rechecks, comparison, inbox boundaries and atomic project references passed.');
}
references().catch(e=>{console.error(e);process.exitCode=1});
