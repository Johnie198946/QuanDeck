import assert from 'node:assert/strict';
import test from 'node:test';
import {findGuidePhotos} from './app/guide-photos.mjs';

test('public guide searches require a source-tool receipt and a current venue',async()=>{
  let reads=0;
  const options={
    domain:{guidePhotoQuery:s=>s.name,venuePhotoRequest:name=>({prompt:name}),readVenuePhotos:v=>v},
    read:async()=>({snapshot:{project:{id:'proj'},name:'博物馆'}}),signal:new AbortController().signal,
    connection:()=>({connectionId:'source',tool:'codex'}),requestId:'req',projectId:'proj',ids:['v'],
    assist:async req=>({...req,output:'explicit',webLookupCompleted:true,sourceSessionId:'src',toolPolicy:'native-web-search',contextPolicy:'new-isolated-session'}),
  };
  assert.equal(await findGuidePhotos(options),'explicit');
  await assert.rejects(findGuidePhotos({...options,assist:async req=>({...await options.assist(req),webLookupCompleted:false})}),/没有可确认/);
  await assert.rejects(findGuidePhotos({...options,assist:async req=>({...await options.assist(req),toolPolicy:'agent-defaults'})}),/没有可确认/);
  await assert.rejects(findGuidePhotos({...options,read:async()=>({snapshot:{project:{id:'proj'},name:String(reads++)}})}),/地点有变化/);
});
