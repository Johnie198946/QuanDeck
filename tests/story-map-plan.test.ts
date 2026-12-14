import assert from 'node:assert/strict';
import {readStoryMapAnswer, cachedStoryMapPlan, requestStoryMapPlan, savedStoryMapWorld, storyMapVersion} from '../src/data/storyMapPlan';
import type {StoryStop} from '../src/data/storyMap';

const stop: StoryStop = {id:'river',authoredHeading:true,title:'河畔走访',level:1,parentId:null,excerpt:'访问三位研究员。'};
const plan = {theme:'travel',worldSeed:'quiet river',sections:[{id:'river',landmarkTheme:'science',summary:'河畔走访访问了三位研究员。',highlights:['三位研究员']}]};
assert.deepEqual(readStoryMapAnswer(JSON.stringify(plan),[stop]),plan);
const illustrated = {...plan,sections:[{...plan.sections[0],landmark:'lighthouse'}]};
assert.deepEqual(readStoryMapAnswer(JSON.stringify(illustrated),[stop]),illustrated);
assert.deepEqual(readStoryMapAnswer('```json\n'+JSON.stringify(plan)+'\n```',[stop]),plan);
for (const payload of [
  {...plan,theme:'no-such-theme'}, {...plan,sections:[]}, {...plan,sections:[...plan.sections,...plan.sections]},
  {...plan,sections:[{...plan.sections[0],landmark:'missing-illustration'}]},
  {...plan,sections:[{...plan.sections[0],id:'another-note'}]}, {...plan,sections:[{...plan.sections[0],highlights:['不存在的发现']}]},
]) assert.throws(()=>readStoryMapAnswer(JSON.stringify(payload),[stop]),/格式不完整/);

async function cacheScopes() {
  const planResult=readStoryMapAnswer(JSON.stringify(plan),[stop]);
  const source=await storyMapVersion('note-01','报告','## 河畔走访',[stop]);
  const cache={version:source,plan:planResult};
  assert.deepEqual(savedStoryMapWorld(cache),{theme:plan.theme,worldSeed:plan.worldSeed});
  assert.equal(savedStoryMapWorld(undefined),undefined);
  assert.equal(savedStoryMapWorld({...cache,plan:{...planResult,worldSeed:' '}}),undefined);
  assert.equal(cachedStoryMapPlan(cache,source,[{...stop,id:'reopened'}])?.sections[0].id,'reopened');
  for(const stale of [
    await storyMapVersion('note-02','报告','## 河畔走访',[stop]),
    await storyMapVersion('note-01','新报告','## 河畔走访',[stop]),
    await storyMapVersion('note-01','报告','## 河畔走访',[stop],'another-project'),
    await storyMapVersion('note-01','报告','## 河畔走访\n新增结论',[stop]),
  ]) assert.equal(cachedStoryMapPlan(cache,stale,[stop]),undefined);
}
async function requestLifecycle() {
  const note = {id:'sample',title:'第一节',body:Array.from({length:14},(_,i)=>'## 第'+(i+1)+'节\n\n正文。').join('\n\n'),history:[],expansions:[],attachments:[],
    revision:1,createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z'};
  let raw = JSON.stringify({schema:1, decisions:[], notes:[note]});
  let changeDuringRequest = false;
  let revision = false;
  const calls: string[][] = [];
  const host = {
    readKnowledge:async()=>raw,
    compareKnowledge:async(previous:string,next:string)=>{
      if (previous !== raw) return false;
      raw = next;
      return true;
    },
    expandKnowledge:async(input:{selection:{quote:string}; agentConnectionId?:string; noteId:string; notePurpose:string})=>{
      assert.equal(input.noteId,'sample');
      assert.equal(input.notePurpose,'story-map');
      assert.ok(input.selection.quote.length <= 6000);
      const {chapters}=JSON.parse(input.selection.quote) as {chapters:{id:string}[]};
      calls.push(chapters.map(chapter=>chapter.id));
      if (changeDuringRequest) {
        const changed=JSON.parse(raw);
        changed.notes[0].body='another edit';
        raw=JSON.stringify(changed);
      }
      return {answer:JSON.stringify({...plan,...(revision && {theme:'science',worldSeed:'ignored replacement seed'}),sections:chapters.map(chapter=>({...plan.sections[0], id:chapter.id}))}),
        agentConnectionId:'test-connection',sourceIds:[note.id]};
    },
  };
  const target = Object.assign(new EventTarget(), {quandeckDesktop:host});
  Object.defineProperty(globalThis,'window',{configurable:true,value:target});
  try {
    const stops=Array.from({length:14},(_,i)=>({...stop,id:'river-'+i,title:'河畔走访 '+i,sectionText:'甲'.repeat(4000)}));
    const version=await storyMapVersion(note.id,note.title,note.body,stops);
    assert.equal(await storyMapVersion(note.id,note.title,note.body,stops),version);
    const input={noteId:note.id,title:note.title,body:note.body,stops,version};
    const [a,b]=await Promise.all([requestStoryMapPlan(input),requestStoryMapPlan(input)]);
    assert.deepEqual(a,b);
    assert.ok(calls.length>1);
    assert.deepEqual(calls.flat(),stops.map(s=>s.id));
    assert.equal(JSON.parse(raw).notes[0].expansions.length,0);
    const atSave = calls.length;
    assert.deepEqual(await requestStoryMapPlan(input),a);
    assert.equal(calls.length,atSave);
    const stored=JSON.parse(raw);
    stored.notes[0].title='新文档';
    raw=JSON.stringify(stored);
    revision=true;
    const editedVersion=await storyMapVersion(note.id,'新文档',note.body,stops);
    const updated = await requestStoryMapPlan({...input,title:'新文档',version:editedVersion});
    assert.equal(updated.worldSeed,plan.worldSeed);
    assert.equal(updated.theme,'science');
    assert.equal(JSON.parse(raw).notes[0].storyMapPlan.version,editedVersion);
    const beforeConflict=JSON.parse(raw);
    beforeConflict.notes[0].title='第三稿';
    raw=JSON.stringify(beforeConflict);
    changeDuringRequest=true;
    await assert.rejects(requestStoryMapPlan({...input,title:'第三稿',version:await storyMapVersion(note.id,'第三稿',note.body,stops)}),/内容已变化/);
    assert.equal(JSON.parse(raw).notes[0].storyMapPlan.version,editedVersion);

    const beforeReopen = JSON.parse(raw);
    beforeReopen.notes[0].body = note.body;
    raw = JSON.stringify(beforeReopen);
    changeDuringRequest = false;
    const reopened = {...input,title:'第三稿',version:await storyMapVersion(note.id,'第三稿',note.body,stops)};
    const controller = new AbortController();
    const canceled = requestStoryMapPlan(reopened,controller.signal);
    controller.abort();
    const retried = requestStoryMapPlan(reopened);
    await assert.rejects(canceled,{name:'AbortError'});
    assert.equal((await retried).sections.length,stops.length);
    assert.equal(JSON.parse(raw).notes[0].storyMapPlan.version,reopened.version);

    const body = '背景是一次社区走访。\n\n' + '[' + '\\*'.repeat(60) + '记录'.repeat(4200) + '\n\n最后决定增设周末场次。';
    raw = JSON.stringify({schema:1,decisions:[],notes:[{...note,title:'社区走访',body}]});
    const ranges: {quote:string;offset:number}[] = [];
    let plans = 0;
    Object.assign(host,{expandKnowledge:async (input:{selection:{quote:string;offset:number};notePurpose:string;revision:number})=>{
      assert.equal(input.revision,1);
      if (input.notePurpose==='story-map-source') {
        ranges.push(input.selection);
        return {answer:input.selection.quote.includes('最后决定') ? '结论是增设周末场次。' : '背景是社区走访。'};
      }
      plans++;
      const data=JSON.parse(input.selection.quote);
      assert.equal(data.mode,'infer');
      assert.match(JSON.stringify(data.notes),/社区走访.*增设周末场次/);
      return {answer:JSON.stringify({...plan,sections:[{...plan.sections[0],title:'走访与下一步',sourceLine:4}]})};
    }});
    const inputWithoutHeadings = {noteId:note.id,title:'社区走访',body,stops:[],
      version:await storyMapVersion(note.id,'社区走访',body,[])};
    const inferred = await requestStoryMapPlan(inputWithoutHeadings);
    assert.ok(ranges.length > 1);
    assert.equal(ranges.map(range=>range.quote).join(''),body);
    assert.ok(ranges.every(({quote,offset})=>body.slice(offset,offset+quote.length)===quote));
    assert.equal(inferred.sections[0].title,'走访与下一步');
    assert.deepEqual(await requestStoryMapPlan(inputWithoutHeadings),inferred);
    assert.equal(plans,1);
  } finally { Reflect.deleteProperty(globalThis,'window'); }
}
Promise.all([cacheScopes(), requestLifecycle()]).catch(error=>{ console.error(error);process.exitCode=1; });
