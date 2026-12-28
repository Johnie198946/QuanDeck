import test from 'node:test';
import assert from 'node:assert/strict';
import {fixedPicture,pexelsPhoto,publishedPhoto} from './app/card-pictures.mjs';
import {desiredPhotos,previewWork,workGuide,workReply} from './app/worknote-agent.mjs';

test('explicit note actions constrain output and require verifiable source phrases',()=>{
 assert.match(workGuide('talk',false,'questions'),/notePoints.*blocks 为空数组/);
 assert.match(workGuide('table',false,'organize'),/notePoints.*可编辑的表格/);
 assert.throws(()=>workGuide('talk',false,'organize'),/本篇操作/);
 assert.throws(()=>workGuide('table',false,'questions'),/本篇操作/);
 assert.doesNotMatch(workGuide('talk'),/notePoints/);
});

test('a progress answer with no match is final, but a malformed payload can still be repaired',async()=>{
 for(const updates of [[],undefined,'invalid']){
   const repair=updates==='invalid';
   const stages=[],requests=[];
   const valid={answer:'没有对应的任务。',updates:[]};
   const answer=await workReply({action:'progress',stats:[],report:stage=>stages.push(stage),guard:()=>{},
     request:{mode:'note',noteId:'n',requestId:'q',revision:1},
     ask:async guide=>{
       requests.push(guide);
       return {answer:JSON.stringify(requests.length===1?{...valid,updates}:valid)};
     },
     parseWorkAnswer:v=>({...v,updates:Array.isArray(v.updates)?v.updates:[],blocks:[],links:[]})});
   assert.equal(requests.length,repair?2:1);
   assert.equal(stages.includes('rechecking'),repair);
   assert.equal(answer.shape.answer,valid.answer);
   assert.deepEqual(answer.work.updates,[]);
 }
});

test('a study checks the final citations during photo lookup and still waits for both before saving',async()=>{
 const {signal}=new AbortController();
 let reads=0,asks=0,release,looking,settled=false;
 const pages=new Promise(resolve=>release=resolve);
 const photos=new Promise(resolve=>looking=resolve);
 const links=['ok','empty','offline'].map(path=>({title:path,url:'https://example.org/'+path}));
 const receipt=workReply({action:'study',stats:[],report:()=>{},signal,guard:()=>signal.throwIfAborted(),
   request:{mode:'note',work:{studyPhase:'write'},noteId:'n',requestId:'q',revision:1,question:'研究简报需要一张现场照片'},
   ask:async()=>{
     if(++asks===1)return {answer:JSON.stringify({answer:'摘要',blocks:[{type:'h'},{type:'p'},{type:'illustration'}]})};
     looking();
     return {answer:'{"photos":[]}'};
   },
   reader:async(url,options)=>{
     reads++;
     assert.equal(options.signal,signal);
     await pages;
     if(url.endsWith('/offline'))throw Error('unavailable');
     return {text:url.endsWith('/empty')?' ':'正文',checkedAt:'2026-01-01'};
   },
   parseWorkAnswer:v=>({...v,links,updates:[]}),
 }).then(result=>{settled=true;return result});
 await photos;
 assert.equal(reads,3);
 assert.equal(settled,false);
 release();
 const result=await receipt;
 assert.deepEqual(result.work.links.map(l=>l.checkedAt),['2026-01-01',undefined,undefined]);
 assert.equal(result.work.verifiedImages,0);
 assert.equal(asks,2);
});

test('photo references must bind a single image to a single public original',()=>{
 const photo='https://www.pexels.com/photo/seeds-123456/';
 const full='https://images.pexels.com/photos/123456/pexels-photo-123456.jpeg';
 const original=pexelsPhoto(photo);
 assert.equal(original,full+'?auto=compress&cs=tinysrgb&w=1080');
 assert.equal(pexelsPhoto(photo,full+'?w=360'),original);
 assert.equal(pexelsPhoto('https://www.pexels.com/zh-cn/photo/123456/'),original);
 assert.equal(fixedPicture(full),original);
 assert.equal(pexelsPhoto(photo,full.replaceAll('123456','333333')),undefined);
 for(const bad of ['not a link',photo.replace('www.','www.other.'),photo.replace('photo/','search/'),photo.replace('https:','http:')]){
    assert.equal(pexelsPhoto(bad),undefined);
 }
 assert.equal(fixedPicture(full.replace('photos/','other/')),undefined);
 assert.equal(fixedPicture(full.replace('images.pexels.com','images.pexels.com.example.org')),undefined);
 assert.equal(fixedPicture(full.replace('photo-123456','photo-222222')),undefined);
 assert.equal(fixedPicture('https://images.unsplash.com/photo-1234567899876-abcdef12?w=6'),
    'https://images.unsplash.com/photo-1234567899876-abcdef12?w=1080&fit=max&fm=jpg&q=82');
});
test('a page preview is neither a search result nor a publisher logo',()=>{
 const page='https://example.org/articles/plants';
 const tag='<meta property="og:image" content="https://example.org/logo.png"><img src="/seeds.jpg">';
 assert.equal(publishedPhoto(tag,page,'https://example.org/seeds.jpg'),'https://example.org/seeds.jpg');
 assert.equal(publishedPhoto(tag,page,'https://example.org/logo.png'),undefined);
 assert.equal(publishedPhoto(tag,page,'https://example.org/other.jpg'),undefined);
 assert.equal(publishedPhoto('<script>'+tag+'</script>',page,'https://example.org/seeds.jpg'),undefined);
 assert.equal(publishedPhoto('<meta property="og:image" content="https://example.org/image.jpg">','https://unsplash.com/s/photos/flower'),undefined);
});
test('observe author quantity and format without a generic tool instruction',()=>{
 assert.equal(desiredPhotos('挑两张横向参考照片'),2);
 assert.equal(desiredPhotos('4张横构图的照片'),4);
 assert.equal(desiredPhotos('在 12 月的计划中配一幅实景照片'),1);
 assert.equal(desiredPhotos('30张'),undefined);
 assert.equal(desiredPhotos('2027 年的计划'),undefined);
 for(const kind of ['table','progress','research','illustration','photo','flow','rewrite','talk']){
   assert.match(workGuide(kind),/当前工作笔记/);
 }
 assert.throws(()=>workGuide('unknown'),/无法识别这项操作/);
});

test('work previews read only supported display fields from the top-level JSON response',()=>{
 assert.equal(previewWork('{"tools":[{"answer":"hidden","blocks":[{"type":"p","text":"private"}]}]}'),undefined);
 assert.equal(previewWork('{"other":"escaped \\"answer\\":\\"hidden\\""}'),undefined);
 assert.equal(previewWork('not a receipt {"answer":"no"}'),undefined);
 assert.equal(previewWork('{"sources":[{"title":"not a heading","text":"hidden"}]}'),undefined);
 assert.equal(previewWork('{"changes":[{"explanation":"private"}]}'),undefined);
 assert.equal(previewWork('{"answer":{},"blocks":[null,{"type":"flow","text":"private"}]}'),undefined);
 const review=JSON.stringify({answer:'请核对提纲',outline:{sections:[{title:'证据'}]},
   blocks:[{type:'p',text:'不预读正文'}],changes:[{index:1,text:'不预读修改'}]});
 assert.deepEqual(previewWork(review,true),{text:'请核对提纲',outline:['证据'],excerpt:undefined});
 const bursts=JSON.stringify({answer:'本次, "目标"',blocks:[{type:'p',text:'先看交付。'},{type:'h',title:'计划'}],sources:[]});
 for(let end=bursts.indexOf(',"blocks"');end<=bursts.length;end++){
   const part=previewWork(bursts.slice(0,end));
   assert.equal(part?.text,'本次, "目标"');
   if(end>bursts.indexOf('。'))assert.equal(part?.excerpt?.text,'先看交付。');
 }
 assert.equal(previewWork('{"answer":"\\u5f00\\u59').text,'开');
 assert.equal(previewWork('{"answer":"第一行\\n\\"进展\\" \\').text,'第一行\n"进展"');
 const block=previewWork('{"blocks":[{"title":"章节","type":"h"},{"type":"p","text":"先收集反馈');
 assert.deepEqual(block,{text:'',outline:['章节'],excerpt:{kind:'draft',text:'先收集反馈'}});
 assert.equal(previewWork('{"changes":[{"index":1,"text":"直接说结果').excerpt.text,'直接说结果');
 const text=JSON.stringify({answer:'一'.repeat(650),blocks:[{type:'p',text:'二'.repeat(650)}]});
 const draft=previewWork('\x60\x60\x60json\n'+text+'\n\x60\x60\x60');
 assert.equal(draft.text.length,600);
 assert.equal(draft.excerpt.text.length,340);
 assert.equal(previewWork('{"ignored":"'+'x'.repeat(24000)+'","answer":"late"}'),undefined);
 assert.equal(previewWork('{"unknown":'+'['.repeat(18000)),undefined);
 assert.match(workGuide('talk',true),/审稿意见/);
 assert.doesNotMatch(workGuide('talk',true),/流程图|矩阵|blocks/);
 assert.match(workGuide('talk'),/blocks/);
});

test('research planning and reviewer feedback never return insertable copy or task updates',async()=>{
 for(const studyPhase of ['outline','revise']){
   const requests=[],stages=[];
   const outline={title:'花园',focus:'哪些样本可以比较？',sections:[
     {title:'口径',point:'先核对样本',evidence:'采集表'},
     {title:'趋势',point:'分析记录',evidence:'观测表'}]};
   const receipt=await workReply({action:'study',stats:[],report:s=>stages.push(s),guard:()=>{},
     request:{mode:'note',noteId:'n',requestId:'q',revision:2,work:{action:'study',studyPhase},question:'请整理研究报告，需要照片'},
     ask:async guide=>{
       requests.push(guide);
       return {answer:JSON.stringify({answer:'请先核对口径',outline:requests.length>1?outline:undefined,
         blocks:[{type:'p',text:'不能写入'}],updates:[{text:'不能登记'}],changes:[{text:'不做替换'}]})};
     },
     parseWorkAnswer:v=>({...v,links:[]})});
   assert.equal(requests.length,2);
   assert.match(requests[0],/只拟研究提纲/);
   if(studyPhase==='revise')assert.match(requests[0],/按作者批注逐项修改/);
   assert.doesNotMatch(requests[0],/可编辑的整篇初稿/);
   assert.deepEqual(receipt.work.outline,outline);
   assert.doesNotMatch(receipt.raw,/不能写入|不能登记|不做替换/);
   assert.deepEqual(receipt.work.blocks,[]);
   assert.deepEqual(receipt.work.updates,[]);
   assert.equal(receipt.work.changes,undefined);
   assert.ok(!stages.includes('photos'));
 }
});
test('an invalid outline or a draft that still ignores the confirmed chapters fails without offering a partial manuscript',async()=>{
 for(const studyPhase of ['outline','write']){
   const calls=[];
   await assert.rejects(workReply({action:'study',stats:[],report:()=>{},guard:()=>{},
     request:{mode:'note',noteId:'n',requestId:'q',revision:1,work:{action:'study',studyPhase}},
     ask:async guide=>{calls.push(guide);return {answer:JSON.stringify({blocks:[{type:'h',text:'错误的章节'},{type:'p',text:'其他内容'}]})}},
     checkStudy:()=>false,parseWorkAnswer:v=>({...v,links:[],updates:[]})}),/提纲/);
   assert.equal(calls.length,2);
 }
});
test('confirmed research requests sourced charts and illustration, and an unsuccessful visual repair preserves the data',async()=>{
 const guide=workGuide('study',false,undefined,'write');
 assert.match(guide,/原小节名/);assert.match(guide,/原创 SVG 插画/);
 assert.match(guide,/pie.*line.*bar/);assert.match(guide,/不凭空补点/);
 for(const improve of [true,false]){
   const calls=[];
   const table={type:'matrix',chart:{kind:'line'},cells:[['时间','份数'],['前',5],['后',6]]};
   const blocks=[{type:'p',text:'样本有限'},{type:'h',text:'趋势'}];
   const receipt=await workReply({action:'study',stats:[],report:()=>{},guard:()=>{},
     request:{mode:'note',noteId:'n',requestId:'q',revision:1,work:{action:'study',studyPhase:'write'}},
     ask:async prompt=>{
       calls.push(prompt);
       return {answer:JSON.stringify({blocks:calls.length===1?[...blocks,table]:
          [...blocks,...improve?[table]:[],{type:'illustration'}]})};
     },checkStudy:work=>work.blocks[1].text==='趋势',parseWorkAnswer:v=>({...v,links:[],updates:[]})});
   assert.equal(calls.length,2);
   assert.deepEqual(receipt.work.blocks[2],table);
   assert.equal(!!receipt.work.blocks[3],improve);
 }
});
