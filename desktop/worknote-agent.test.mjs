import test from 'node:test';
import assert from 'node:assert/strict';
import {fixedPicture,pexelsPhoto,publishedPhoto} from './app/card-pictures.mjs';
import {desiredPhotos,workGuide,workReply} from './app/worknote-agent.mjs';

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
