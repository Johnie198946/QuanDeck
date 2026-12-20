import test from 'node:test';
import assert from 'node:assert/strict';
import {readTravelReceipt} from './app/travel-receipt.mjs';
import {assortedPhotos,subjectPhotos} from './app/travel-albums.mjs';
import {matchingBoards,directService} from './app/travel-evidence.mjs';
import {admissionIssue,entryHours,commonHours,publicBath} from './app/travel-admission.mjs';
import {mergeReview,planAudit,assess} from './app/travel-review.mjs';

const date='2030-04-30';
const visit=['10:00','11:20','visit','日归泡汤','蓝山馆','蓝山馆','确认时段','p','s1','plan','',''];
const sources=[['s1','导览','https://visitor.example.org/springs'],
  ['s2','运营公司','https://spa.example.org/bath'],
  ['s3','相同页面','https://spa.example.org/bath#photos']];
const original={start:date,days:[{name:'看雪',events:[visit]}],sources,
  places:[['p','蓝山馆','北区','日归温泉','入浴','s1','蓝山馆']],
  profiles:[{id:'p',address:'北区三号',hours:'上午至晚间',sources:'s1'}]};
const rows=[['s1','guide','09:00','20:00','',[]],['s2','operator','12:30','21:30','19:15',[1]]];

test('day guest hours keep supported and distinct intervals, never invent a second source',()=>{
 const times=entryHours([...rows,['s3','operator','10:00','21:00'],['missing','guide','07:00','12:00'],
  ['s3','guide','09:30','09:00']],sources);
 assert.deepEqual(times,rows);
 assert.deepEqual(commonHours(times),{start:'12:30',end:'20:00',closed:[1],last:'19:15',operator:true,count:2});
 assert.deepEqual(entryHours([['s1','operator','09:30','12:00','15:00',[0]]],sources),[]);
 assert.equal(publicBath(visit),true);
 for(const t of ['入住泡汤','住客浴场泡汤','退房与行李寄存','确认日归入浴','取消日归温泉','日归温泉接车候车'])
  assert.equal(publicBath([...visit.slice(0,3),t],'日归温泉'),false,t);
});

test('a newly checked time rewrites only the relevant profile on a changed day',()=>{
 const before=readTravelReceipt(original);
 const issues=planAudit(before,'温泉');
 assert.equal(issues.find(i=>i.kind==='admission')?.level,3);
 const day={name:'看雪',events:[['13:00','14:10',...visit.slice(2)]]};
 const raw=mergeReview(before,{patches:[[1,day]],profiles:[{id:'p',hours:'下午',entryHours:rows,fee:'一般票',
  address:'不可替换',sources:'s2'}]});
 const after=readTravelReceipt(raw);
 assert.equal(after.profiles[0].address,'北区三号');
 assert.equal(after.profiles[0].hours,'下午');
 assert.equal(after.profiles[0].sources,'s1,s2');
 assert.equal(after.profiles[0].admission.last,'19:15');
 assert.equal(before.profiles[0].hours,'上午至晚间');
 assert.ok(assess(issues,planAudit(after,'温泉')));
 assert.equal(admissionIssue(after,day.events[0],date),undefined);
 assert.equal(admissionIssue(after,visit,date).level,8);
 assert.match(admissionIssue(after,day.events[0],'2030-04-29').why,/周一休馆/);
 assert.match(admissionIssue(after,['19:20','19:55',...visit.slice(2)],date).why,/19:15/);
});

test('one guide is not operator evidence and contradictory sources do not grant admission',()=>{
 const plan=structuredClone(original);
 plan.profiles[0].entryHours=rows.slice(0,1);
 assert.match(admissionIssue(plan,visit,date).why,/经营方/);
 plan.profiles[0].entryHours.push(['s2','operator','20:00','22:00','',[1]]);
 assert.match(admissionIssue(plan,visit,date).why,/不相交/);
});
test('a limited express direction stays separate from a brand and a through train changes number',()=>{
 const board={label:'海岸特急東港方面',direction:'東港方面',holiday:'board',lineHoliday:'matrix',station:'list'};
 assert.equal(matchingBoards([board],'東港',true).length,1);
 assert.equal(matchingBoards([board],'港',true).length,0);
 assert.equal(matchingBoards([board],'東港',false).length,0);
 const html='<table><tr><th>列車番号</th><td colspan="2">321M</td><td colspan="2">331M</td></tr>'+
   '<tr><td><a href="/timetable/list1.html">山</a></td><td>09:10発</td><td>3</td><td></td><td></td></tr>'+
   '<tr><td><a href="/timetable/list2.html">川</a></td><td>09:30着</td><td>5</td><td>09:37発</td><td>4</td></tr>'+
   '<tr><td><a href="/timetable/list3.html">東港</a></td><td></td><td></td><td>10:31着</td><td>7</td></tr></table>';
 assert.equal(directService(html,'山','東港','09:10'),undefined);
 assert.equal(directService(html,'川','東港','09:37').train,'331M');
 assert.equal(directService(html,'川','東港','09:37').out,'7');
 assert.equal(directService(html,'川','東港','09:30'),undefined);
});
test('airport stations and food stalls can share a category without being the same subject',()=>{
 const pics=['Hill_Station_building','空港駅駅舎','Dinner_寿司','ロール（食堂）','Internet_Kiosk_at_Airport_Station',
  'Airlines_Lounge_Terminal','Police_officers_at_Hill_Station','P78294','HillStationSignboard'].map(v=>({
   url:'https://img.example.org/'+encodeURIComponent(v)+'.jpg',page:'https://commons.wikimedia.org/wiki/File:'+encodeURIComponent(v)+'.jpg',caption:'空港駅'}));
 const keep=subjectPhotos(assortedPhotos(pics),['p','空港駅','','车站','','','空港駅']);
 assert.deepEqual(keep.map(v=>pics.indexOf(v)).sort(),[0,1,8]);
 assert.equal(subjectPhotos([pics[2]],['p','寿司店','','餐厅']).length,1);
});

test('closing at the end of the service day and hotel names with a station prefix',()=>{
 const slots=[['s1','guide','09:15','24:00','',[]],['s2','operator','10:00','24:00','22:30',[]]];
 const h=commonHours(entryHours(slots,sources));
 assert.deepEqual(h,{start:'10:00',end:'24:00',last:'22:30',closed:[],operator:true,count:2});
 for(const pair of [['24:00','24:00'],['10:00','24:30'],['11:30','00:00']])
   assert.deepEqual(entryHours([['s1','operator',...pair]],sources),[]);
 const plan=structuredClone(original);
 plan.profiles[0].entryHours=slots;
 assert.equal(admissionIssue(plan,visit,date),undefined);
 assert.equal(admissionIssue(plan,['23:00','23:45',...visit.slice(2)],date)?.level,8);
 plan.places[0][3]='商务酒店';
 plan.days[0].events=[['13:00','16:05','visit','午休','駅前北ホテル','駅前北ホテル','按体力休息','p']];
 const warnings=()=>planAudit(plan,'冬季看雪').filter(x=>x.kind==='shelter');
 assert.equal(warnings().length,0);
 plan.days[0].events[0][3]='车站候车';
 assert.equal(warnings().length,1);
});

test('the JR alternate calendar follows only the same run and exact date',async()=>{
 const {datedService}=await import('./app/travel-evidence.mjs');
 const board=(cls,mark,num='127M')=>'<table><tr><th>列車番号</th><td>'+num+'</td></tr>'+
   '<tr><td><a href="/timetable/list1.html">峠</a></td><td>15:10発</td><td>3</td></tr>'+
   '<tr><td><a href="/timetable/list2.html">湾</a></td><td>16:13着</td><td>9</td></tr></table>'+
   'このページに表示されている時刻で運転する日<table class="calendar-month"><caption>2030年1月</caption>'+
   '<tr><td class="'+cls+'"><span>'+mark+'</span></td></tr></table>';
 const page='https://timetables.jreast.co.jp/2912/train/020/123456.html';
 const input=board('other','<a href="123457.html">21</a>');
 const base={train:'127M',dep:'15:10',arr:'16:12',platform:'2',out:'6'};
 const load=async (source=input,reply=board('ok','21'),visits=[])=>datedService(source,page,base,'峠','湾','2030-01-21',
   AbortSignal.timeout(400),async href=>{visits.push(href);return reply});
 const hits=[],target=await load(undefined,undefined,hits);
 assert.deepEqual(hits,[page.replace('123456','123457')]);
 assert.deepEqual([target.train,target.arr,target.platform,target.out,target.url,target.serviceDay],
   ['127M','16:13','3','9',hits[0],'listed']);
 const bad=[];
 for(const ref of ['123456.html','../123450.html','https://example.com/123450.html','123450.html?q=1'])
   assert.notEqual((await load(input.replace('123457.html',ref),undefined,bad)).serviceDay,'listed');
 assert.deepEqual(bad,[]);
 assert.equal((await load(input,board('ok','21','191M'))).serviceDay,'unlisted');
 assert.equal((await load(input,board('ok','21').replace('15:10','15:18'))).serviceDay,'unlisted');
 assert.notEqual((await load(input,board('ok','22'))).serviceDay,'listed');
 assert.equal((await load(board('ng','21'))).serviceDay,'unlisted');
 assert.equal((await load(board('ok','21'))).url,page);
});

test('a second checker may reuse source labels without borrowing a previous day or bath',()=>{
  const earlier={name:'温泉',events:[visit]};
  const source=['new1','早班列车','https://timetables.example.org/train'];
  const before={days:[earlier,earlier],sources:[sources[0],source],places:[],profiles:[]};
  const update={patches:[[2,{name:'返程',events:[
    ['10:00','11:00','train','机场快线','城站','机场站','','','new1,s1,new2','reference','','']
  ]}]],places:[['z','机场','机场','','','new1,new2']],
    sources:[['new1','快线时刻','https://operator.example.org/airport'],['new2','温泉',sources[0][2]],
      ['check1','候车处','https://operator.example.org/platform']],
    profiles:[{id:'z',sources:['new1','new2'],entryHours:[['new1','operator','10:00','17:00']]}]};
  const frozen=structuredClone(update),fixed=mergeReview(before,update);
  assert.deepEqual(before.days[0],fixed.days[0]);
  assert.deepEqual(update,frozen);
  const rewritten=fixed.sources.find(v=>v[2]===update.sources[0][2])[0];
  assert.ok(!['check1','new1'].includes(rewritten));
  assert.equal(fixed.days[1].events[0][8],rewritten+',s1');
  assert.equal(fixed.places[0][5],rewritten+',s1');
  assert.equal(fixed.profiles[0].sources,rewritten+',s1');
  assert.equal(fixed.profiles[0].entryHours[0][0],rewritten);
  assert.deepEqual(fixed.sources.find(v=>v[0]==='new1'),source);
  for(const conflict of ['https://other.example.org/another','file:///private/invalid','http://localhost/']){
    const unsafe=structuredClone(update);
    unsafe.sources.push(['new1','破损来源',conflict]);
    const checked=mergeReview(before,unsafe);
    assert.equal(checked.days[1].events[0][8],'s1');
    assert.equal(checked.profiles[0].entryHours[0][0],'');
  }
});
