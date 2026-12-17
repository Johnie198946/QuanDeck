import assert from 'node:assert/strict';
import {createEmptySnapshot} from '../src/data/projectStorage';
import {emptyKnowledge} from '../src/data/knowledgeNotes';
import {guideOwner} from '../src/data/projectOutcome';
import {mapRecord,travelCardClip} from '../src/data/maps/travelCardClip';
import {emptyTripPlan} from '../src/data/tripPlan';
import {guidePhotoQuery,guidePlaces,readVenuePhotos,venuePhotoRequest} from '../src/data/projections/guidePlaces';
import {outcomePictures,outcomePictureSources} from '../src/data/outcomePictures';

const snapshot=createEmptySnapshot({id:'identifier-private',name:'私人旅行计划',outcomeNoteTemplate:'travel'});
const library=emptyKnowledge(),owner=guideOwner(library,snapshot.project);
const reply={id:'reply-001',title:'私密笔记',at:'2026-12-17T11:00:00Z'};
const clip=travelCardClip({kind:'places',title:'旅行线索',places:[
  {name:'海湾酒店',category:'hotel',description:'靠近车站',address:'酒店街 17 号',lat:35,lon:133,
    stay:{room:'榻榻米',photos:[{url:'https://img.example.org/room.jpg',kind:'room',sourceUrl:'https://example.org/rooms'},
      {url:'https://img.example.org/hall.jpg?token=secret',kind:'property'}]}},
  {name:'港口食堂',category:'restaurant',sourceUrl:'https://example.org/food',photoUrl:'https://img.example.org/menu.jpg',lat:35.01,lon:133.01},
]});
owner.records=[mapRecord(snapshot.project,reply,clip)];
owner.projectTripPlan=emptyTripPlan('行程');
owner.projectOutcome={id:'edition',title:'海岸小镇',at:reply.at,template:'travel',body:'仅限成员阅读',sources:[],
  travel:{dayCount:1,days:[{day:1,text:'午餐',places:[{name:'港口食堂',category:'food',description:'午餐',time:'12:00–13:00'}]}]}};
const venues=guidePlaces(snapshot,library);
assert.equal(venues.length,2);
assert.deepEqual(venues.map(p=>[p.point.label,p.days,p.photos.length]),[['港口食堂',[1],1],['海湾酒店',[],1]]);
const pictures=outcomePictures(library,snapshot);
assert(pictures.some(item=>item.title.includes('客房')));
assert.equal(pictures.length,2);
assert.doesNotMatch(JSON.stringify(pictures),/https|secret/);
assert.match(JSON.stringify([...outcomePictureSources(library,snapshot).values()]),/example.org\/rooms/);
const selected=guidePhotoQuery(snapshot,library,[venues[1].id]);
assert.throws(()=>guidePhotoQuery(snapshot,library,['unknown']),/变化/);
const request=venuePhotoRequest(selected);
assert.match(request.prompt,/海湾酒店/);
assert.doesNotMatch(request.prompt,/私人旅行计划|酒店街|identifier-private|港口食堂|仅限成员|133|私密笔记|榻榻米/);
const valid={ref:'V1',url:'https://img.example.org/pool.webp',source:'https://example.org/hotel',caption:'泳池',credit:'公开图库'};
const result=readVenuePhotos({photos:[valid,valid,{...valid,ref:'V2',url:'https://img.example.org/other.jpg'},
  ...['file:///tmp/picture','https://127.0.0.1/a','http://example.org/picture','https://img.example.org/b?key=secret','https://localhost/picture','https://host.internal/a'].map(url=>({...valid,url}))]},selected);
assert.deepEqual(result,[{name:'海湾酒店',id:selected[0].id,photos:[{url:valid.url,caption:valid.caption,source:valid.source,credit:valid.credit}]}]);
owner.projectVenuePhotos={[selected[0].id]:result[0].photos};
assert.equal(guidePlaces(snapshot,library)[1].photos.length,2);
owner.records=[];
assert.equal(guidePlaces(snapshot,library).length,1);
assert.throws(()=>guidePhotoQuery(snapshot,library,[selected[0].id]),/变化/);
console.log('PASS sourced venue galleries, constrained photo lookup, deduplication and removal');
