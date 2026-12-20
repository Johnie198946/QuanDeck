import assert from 'node:assert/strict';
import test from 'node:test';
import {publicStops} from './app/travel-locations.mjs';
import {japanStation} from './app/travel-evidence.mjs';

const leg=(a,b)=>['09:00','10:00','train','',a,b,'','','','plan','',''];
const search=(events,lookup,read,area='日本',places=[])=>publicStops({area,days:[{events}],places,profiles:[],legs:[]},
  [],true,japanStation,new AbortController().signal,lookup,read);

test('early train legs query only short public station names and coalesce equivalent labels',async()=>{
  const calls=[];
  const events=[leg('东京站','早户车站'),leg('東京駅','越后汤泽站'),leg('我家附近的车站','办公室站'),
    leg('住址东京站','未知酒店接驳站'),leg('我家駅','私の自宅駅'),leg('待定站','東京駅东口'),
    leg('甲站','東京站 # 电话'),leg('某处站','公司站'),leg('巴士站','地铁站')];
  events.at(-2)[2]='walk';
  const places=[['a','甲站','位置','地址','','','乙街道']];
  await search(events,async name=>{calls.push(name);return []},undefined,'日本',places);
  assert.deepEqual(calls.sort(),['東京駅','早戸駅','越後湯沢駅'].sort());
});

test('use the local prefecture for same-name transfers and never substitute one operator for another',async()=>{
  const fallback=[],requests=[];
  const read=async href=>{
    const url=new URL(href),label=url.searchParams.get('search');
    if(label){
      requests.push(label);
      if(label==='郡山駅')return {search:[{id:'Q1',label,description:'奈良県の駅'},{id:'Q2',label,description:'福島県の駅'}]};
      return {search:[{id:'Q3',label,description:'東京都の駅'},{id:'Q4',label:label+'（私鉄）',description:'東京都の駅'}]};
    }
    requests.push(url.searchParams.get('ids'));
    const claim=value=>[{mainsnak:{datavalue:{value}}}];
    return {entities:{Q2:{labels:{ja:{value:'郡山駅'}},claims:{P17:claim({id:'Q17'}),
      P625:claim({globe:'https://www.wikidata.org/entity/Q2',longitude:140.39,latitude:37.4})}}}};
  };
  const points=await search([leg('郡山站','浅草站'),leg('浅草駅','郡山駅')],async n=>{fallback.push(n);return []},read,'福岛县、東京都');
  assert.deepEqual(requests,['郡山駅','浅草駅','Q2']);
  assert.deepEqual(fallback,[]);
  assert.deepEqual(points.map(p=>[p.name,p.labels,p.xy]),[['郡山駅',['郡山站','郡山駅'],[140.39,37.4]]]);
});
