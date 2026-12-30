import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareDraft} from './app/travel-draft-fit.mjs';
import {planAudit} from './app/travel-review.mjs';
import {departureWindow} from './app/travel-timing.mjs';

const row=(a,b,title,mode='visit',to='',detail='')=>[a,b,mode,title,'',to,detail,''];
const day=(events,more={})=>({n:1,events,...more});
const material=(extra={})=>({shape:{days:[],places:[]},planning:{area:'日本',total:3},scheduled:[],...extra});
const starts=d=>d.events.map(e=>e[0]);

test('an urban transfer is not an intercity service, and the editable draft includes its actual buffer',()=>{
  const prev=row('14:00','14:20','换乘大阪地铁');
  const metro=row('14:20','14:40','前往难波住宿区','train','难波');
  const d=day([prev,metro],{base:'大阪·难波'});
  assert.equal(prepareDraft([d],material(),''),'');
  assert.deepEqual(starts(d),['14:00','14:30']);
  assert.equal(metro[1],'14:50');
  const window=(title,fixed=false)=>departureWindow({mode:'visit',title:prev[3]},{mode:'train',title,fixed});
  assert.equal(window(metro[3]).important,false);
  assert.equal(window('乘坐特急列车').important,true);
  assert.equal(window('去机场').important,true);
  assert.equal(window(metro[3],true).important,true);
  assert.equal(departureWindow({mode:'visit'},{mode:'car',title:'现场打车'}).goal,10);
  assert.equal(departureWindow({mode:'visit'},{mode:'car',title:'预约接车'}).goal,15);
  assert.equal(departureWindow({mode:'visit'},{mode:'car',title:'自驾'}).goal,0);
});

test('station access, tickets, transfers and two separate venues consume time without shortening the visit',()=>{
  const d=day([row('08:30','09:00','寄存行李'),row('09:00','10:00','新干线','train','北站'),
    row('10:20','11:50','博物馆','visit','北馆'),row('11:40','12:20','午餐','meal','南街')],{base:'北站'});
  assert.equal(prepareDraft([d],material(),''),'');
  assert.deepEqual(starts(d),['08:00','09:00','10:20','12:05']);
  assert.equal(d.events[3][1],'12:45');
  const plane=day([row('06:00','07:30','入境取行李'),row('08:00','09:00','机场列车','train')],{base:'北站'});
  plane.events.unshift(row('01:00','06:00','抵达机场','flight'));
  prepareDraft([plane],material(),'');
  assert.deepEqual(starts(plane),['01:00','06:00','08:00']);
  const outbound=day([row('09:15','10:15','机场快线','train'),row('10:30','12:30','返航','flight')]);
  const original=structuredClone(outbound.events);
  assert.match(prepareDraft([outbound],material(),''),/还差 75 分钟/);
  assert.deepEqual(outbound.events,original);
});

test('leave real slack after baggage claim and use the airport arrival target if a train is missed',()=>{
  const d=day([row('09:00','10:00','机场快线','train','机场'),row('13:00','16:30','返程','flight'),
    row('16:30','17:30','过关取行李'),row('17:50','18:50','回家','car')],{n:3});
  assert.equal(prepareDraft([d],material(),''),'');
  assert.deepEqual(starts(d),['09:00','13:00','16:30','18:10']);
  assert.match(d.events[0][6],/若错过.+10:00/);
  const once=structuredClone(d);
  prepareDraft([d],material(),'');
  assert.deepEqual(d,once);
});

test('a locked visit, known train and booked pick-up cannot be moved to force a connection',()=>{
  for(const [props,request,scheduled] of [
    [{},'09:00 结束参观',[]],
    [{6:'预约入场'},'',[]],
    [{8:'source'},'',[]],
    [{9:'reference'},'',[]],
    [{},'',[[1,'08:30','09:00','visit','庭园','','','已确认']]],
  ]){
    const first=Object.assign(row('08:30','09:00','庭园'),props);
    const d=day([first,row('09:00','10:00','预约接车','car')],{base:'南站'});
    const original=structuredClone(d.events);
    assert.match(prepareDraft([d],material({scheduled}),request),/还差 15 分钟/);
    assert.deepEqual(d.events,original);
  }
});

test('check-in uses the local country and any explicit property policy, with luggage before opening',()=>{
  for(const [country,time,detail,policy] of [
    ['日本','14:00','','15:00'],['泰国','10:30','','12:00'],['泰国','12:00','',''],
    ['日本','15:00','',''],['日本','13:30','酒店规定14:00后入住','14:00'],
    ['日本','13:30','13:00起可入住',''],['日本','11:00','已订提前入住',''],
    ['日本','11:00','不可提前入住','15:00'],['日本','11:00','可提前入住',''],
  ]){
    const stay=row(time,'15:30','酒店入住','visit','古街',detail);
    const d=day([stay],{nightCountry:country,nightCity:'海城',focusArea:'东区'});
    prepareDraft([d],material(),'');
    if(policy){
      assert.match(stay[3],/寄存/);
      assert.ok(stay[6].includes(policy));
    }else assert.equal(stay[3],'酒店入住');
    assert.equal(d.base,'海城·古街');
  }
});

test('one nearby overnight base across segments unless the traveler chose a change',()=>{
  const stay=(n,base,city='京都')=>day([row('10:00','12:00','古寺','visit','东山'),
    row('15:00','15:30','入住酒店','visit',base)],{n,base,nightCity:city});
  const old={base:'京都·祇园'},m=material({shape:{days:[old],places:[]}});
  const first=stay(2,'京都站');
  prepareDraft([first],m,'不想换酒店，已经订了机票');
  assert.equal(first.base,'京都·祇园');
  assert.equal(first.events[1][5],'京都·祇园');
  const next=stay(2,'京都站');
  prepareDraft([next],m,'第二晚我想换酒店');
  assert.equal(next.base,'京都站');
  const booked=stay(2,'东山旅馆');
  booked.events[1][6]='已订';
  prepareDraft([booked],m,'');
  assert.equal(booked.base,'东山旅馆');
  const other=stay(2,'难波','大阪');
  prepareDraft([other],m,'');
  assert.equal(other.base,'大阪·难波');
  const final=stay(3,'待定');
  prepareDraft([final],m,'');
  assert.equal(final.base,'');
  const home=day([row('17:20','18:10','到家')],{n:3,base:'古城站'});
  prepareDraft([home],m,'');
  assert.equal(home.base,'');
  assert.deepEqual(old,{base:'京都·祇园'});
});

test('a usable area comes from the focus or next overnight station, not a guessed hotel',()=>{
  const a=day([row('09:00','09:15','古塔','visit','西街'),row('10:00','14:00','散步','visit','东桥')],{base:'市区',nightCity:'海城'});
  const b=day([row('09:00','12:00','散步','visit','东桥'),row('15:00','18:00','特急','train','山城站')],{n:2,nightCity:'山城'});
  prepareDraft([a,b],material(),'');
  assert.equal(a.base,'海城·东桥一带');
  assert.equal(b.base,'山城站一带');
  const own=day([row('09:00','10:00','散步','visit','东桥')],{base:'酒店'});
  assert.equal(prepareDraft([own],material({planning:{total:3,ownStay:true}}),''),'');
  assert.equal(own.base,'');
});

test('do not reward packing in saved places or doubling back, but respect an explicit repeat',()=>{
  const d=day([row('09:00','10:00','庭园','visit','西街'),row('11:00','12:00','古寺','visit','北桥'),
    row('14:30','15:00','沿河','visit','西街')]);
  assert.match(prepareDraft([d],material(),'少折返'),/重复折返/);
  assert.equal(prepareDraft([d],material(),'再访西街'),'');
  d.events[2][1]='16:00';
  assert.match(prepareDraft([d],material(),'不要多排'),/超过两个/);
});

test('a full shopping day is distinct from a brief stop, a half day and a flight day',()=>{
  const question='在最后一座城至少留一整天去购物';
  const issue=(events,q=question)=>planAudit({days:[{events,name:'购物日'}]},q,{},{total:1,flexible:true})
    .some(s=>s.kind==='wholeDay');
  const am=row('10:00','12:00','购物');
  const pm=row('13:00','17:30','购物');
  assert.ok(issue([am]));
  assert.ok(!issue([am,pm]));
  assert.ok(issue([am,pm,row('19:30','21:00','返程','flight')]));
  assert.ok(!issue([am],'不需要一整天购物'));
  assert.ok(!issue([am],'保留一天泡温泉。购物就逛一会。'));
});
