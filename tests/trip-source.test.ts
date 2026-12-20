import assert from 'node:assert/strict';
import {blankNote} from '../src/components/knowledge/noteDraft';
import {suggestBrief,tripDateChange} from '../src/data/tripBrief';
import {tripSource,tripMaterials} from '../src/data/tripSource';
import {currentVenues} from '../src/data/venueUpdate';
import type {TripPlan} from '../src/data/tripPlan';
import {findVenue,refinedIdea} from '../src/data/placeContinuity';
import {studioContext,type Studio,type StudioPlace} from '../src/data/travelStudio';

const work:Studio={seed:'写出分析框架',kind:'note',favorites:[],turns:[],clips:[],work:{
 owner:{project:'report'},refs:[],edition:{kind:'study',turn:'first'}
}};
const report={...blankNote(),title:'GITEX 2026：市场洞察',body:'截至 2026 年 12 月 20 日，现场调研考察了与旅行社有关的项目。',studio:work};
assert.deepEqual(tripSource('',report),{idea:'',reference:report.title});
assert.equal(tripSource('做一份给管理层的汇报',report).idea,'');
assert.deepEqual(tripSource('我想去京都',report,true),{idea:'我想去京都',reference:report.title});
assert.equal(tripSource('',{...report,studio:undefined,body:'2026-12-20 会议纪要'}).idea,'');
const prompt='从香港去迪拜参展，2027 年 2 月 10 日出发，5 天，和同事。';
const source=tripSource(prompt,report);
assert.equal(source.idea,prompt);
const brief=suggestBrief(source.idea);
assert.equal(brief.destination,'迪拜');
assert.equal(brief.start,'2027-02-10');
assert.equal(brief.days,5);
assert.equal(brief.companions,'和同事');
const idea='从香港去日本只见线，拍火车、看雪，留一天去东京购物，春节去 11 天。';
assert.equal(tripSource('',{...blankNote(),title:'我的想法',body:idea}).idea,idea);
assert.equal(tripSource('京都，4 天').idea,'京都，4 天');
assert.equal(tripSource('',{...blankNote(),title:'日本行程',body:'只见线，11 天。'}).idea,'只见线，11 天。');
assert.equal(tripSource('迪拜，4天，和同事',report).idea,'迪拜，4天，和同事');
assert.equal(tripSource('',{...report,studio:undefined}).idea,'');
const clips=tripMaterials([],report);
assert.equal(clips[0].noteRef,report.id);
assert.equal(tripMaterials(clips,report),clips);
assert.equal(tripMaterials([]).length,0);
const studio:Studio={...work,kind:'travel',trip:brief,seed:prompt,clips,work:{owner:{project:'next'},refs:[
  {key:'logistics',label:'出差',title:'交通',project:'other',stamp:'v1',text:'车站出口有接驳车'}
]}};
for(const mode of ['ideas','plan'] as const){
 const context=studioContext({...blankNote(),studio},mode);
 assert.match(context,/车站出口有接驳车/);
 assert.match(context,/现场调研/);
 const removed=studioContext({...blankNote(),studio:{...studio,clips:[],work:{refs:[]}}},mode);
 assert.doesNotMatch(removed,/车站出口有接驳车|现场调研/);
}

const change=tripDateChange(prompt,{...brief,days:6});
assert.deepEqual(change,{before:'5 天',after:'6 天'});
assert.deepEqual(tripDateChange(prompt,{...brief,start:'2027-02-16'}),{before:'2027-02-10',after:'2027-02-16'});
assert.equal(tripDateChange(prompt,brief),undefined);
assert.equal(tripDateChange('只见线，留一天购物',brief),undefined);
assert.match(studioContext({...blankNote(),studio},'ideas'),/规划页确认的条件优先于旧描述/);

const lounge='https://www.jumeirah.com/en/stay/dubai/jumeirah-emirates-towers/dining/emirates-daefi-lounge';
const original={local:'Daefi Lounge',turn:'a',region:'迪拜',point:{},
 profile:{photos:[],address:'Jumeirah Emirates Towers 酒店塔楼低层，迪拜'},sources:[['ref1','Daefi',lounge]]} as unknown as StudioPlace;
const update={...original,turn:'b',region:'迪拜 Trade Centre 2',
 profile:{...original.profile,address:'Daefi Lounge, Lower Level, Jumeirah Emirates Towers, Dubai',photos:[{url:lounge,page:lounge}]}} as StudioPlace;
assert.equal(refinedIdea([update],original),update);
assert.equal(refinedIdea([update],{...original,point:{...original.point,lat:25,lon:55}}),undefined);
assert.equal(refinedIdea([update],{...original,region:'大阪'}),undefined);
assert.equal(refinedIdea([update],{...original,sources:[]}),undefined);
assert.equal(refinedIdea([update],{...original,profile:{...original.profile,address:'Other hotel, Dubai'}}),undefined);
assert.equal(refinedIdea([update,{...update,turn:'c'}],original),undefined);

{
 const dated='我一个人 2027 年 2 月 10 日到 20 日从香港去日本，成田机场第一航站楼往返。先看雪中列车和日归温泉的实景，选完再排。';
 const original={...blankNote(),title:'出发日',body:dated};
 assert.equal(tripSource('',original).idea,dated);
 assert.equal(tripSource(dated,report).idea,dated);
 assert.equal(tripSource('',{...report,body:dated}).idea,'');
 assert.equal(tripSource('',{...original,body:'从香港到东京的机场经营数据，整理给董事会。'}).idea,'');
 const other='2028 年 4 月 2 日从成都到兰州，单人，4 天公共交通。想在河边等日落。';
 assert.equal(tripSource('',{...original,body:other}).idea,other);
 assert.equal(suggestBrief(tripSource('',original).idea).days,11);
}

{
 // Same resort returned as an empty initial translation and as a planned
 // visit. Reflect the planned key in chat, without exchanging evidence.
 const name='Alpine汤泽滑雪场';
 const idea={name,local:'ALPINE湯沢スキー場',region:'汤泽町',kind:'滑雪',turn:'a',at:'2026-01-01',key:'initial',
   profile:{photos:[],address:'',ideaProof:null},point:{label:'ALPINE湯沢スキー場'},sources:[]} as unknown as StudioPlace;
 const stop={...idea,key:'planned',local:name,turn:'b',at:'2026-01-02',region:'日本',kind:''};
 const plan={days:[{items:[{journey:{mode:'visit',placeKey:'planned'}}]}]} as TripPlan;
 const view=currentVenues(plan,[idea,stop]);
 assert.equal(view.length,1);
 assert.equal(view[0].key,'planned');
 assert.deepEqual(view[0].rounds,['b','a']);
 assert.equal(findVenue(view,idea)?.key,'planned');
 assert.equal(findVenue(view,{...idea,turn:'unrelated'}),undefined);
 assert.equal(stop.earlierIdea,undefined);
 assert.equal(idea.key,'initial');
 assert.equal(currentVenues(undefined,[idea,stop]).length,2);
 assert.equal(currentVenues(plan,[idea,stop],[idea.key]).length,2);
 for(const distinct of [
    {...idea,local:'別のスキー場'}, {...idea,region:'日本'}, {...idea,point:{...idea.point,personalPin:true}},
    {...idea,profile:{...idea.profile,address:'1-2-3'}}, {...idea,profile:{...idea.profile,booking:'予約'}},
    {...idea,turn:'b'}, {...idea,point:{...idea.point,lat:36,lon:139}},
    {...idea,sources:[['ref','other','https://example.org/other']]}
 ] as StudioPlace[])assert.equal(currentVenues(plan,[stop,distinct]).length,2);
 assert.equal(currentVenues(plan,[idea,stop,{...idea,key:'other'}]).length,3);
}
