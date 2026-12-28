import {createHash} from 'node:crypto';

import {browseQuery,publicQuery,publicAreas,themes,interests,normalizeScope,atlasLabels,countryPrefix,broad,matchesCity} from './travel-query.mjs';
export {matchesCity,catalogRegion} from './travel-query.mjs';

// Cross-script references for public guides that don't print the Thai
// spelling in their page titles. These are lookup hints, never results.
// Read the actual article, checking its heading, romanisation AND city.
const guideKey=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]/gu,'');
const tourismGuides=[
  ['曼谷','バンコク','wat-arun','ワット・アルン (暁の寺)','Wat Arun',
    ['วัดอรุณราชวราราม','วัดอรุณราชวรารามราชวรมหาวิหาร','วัดอรุณ','郑王庙','黎明寺','Wat Arun Ratchawararam']],
  ['大城','アユタヤ','wat-chai-wattanaram','ワット・チャイワッタナラーム','Wat Chai Wattanaram',
    ['วัดไชยวัฒนาราม','柴瓦塔那兰寺','柴瓦塔纳兰寺','Wat Chaiwatthanaram']],
  ['大城','アユタヤ','wat-rajaburana','ワット・ラチャブラナ','Wat Rajaburana',
    ['วัดราชบูรณะ','拉差布拉纳寺','拉嘉布拉那寺','Wat Ratchaburana']],
  ['大城','アユタヤ','wat-putthai-sawan','ワット・プッタイサワン','Wat Putthai Sawan',
    ['วัดพุทไธศวรรย์','普泰沙旺寺','Wat Phutthaisawan']],
];
export function publisherGuide({name,local,region}){
  const nameKey=guideKey(name?.replace(/[（(][^()（）]+[）)]$/u,''));
  const key=guideKey(local);
  for(const [city,area,slug,title,latin,aliases] of tourismGuides){
    if(city!==region)continue;
    const keys=[...aliases,title,latin].map(guideKey);
    if(!keys.includes(key||nameKey))continue;
    // Do not use a contradictory pair of labels for two sites.
    if(tourismGuides.some(([,,,,,list])=>list.some(n=>guideKey(n)===nameKey))&&!keys.includes(nameKey))return;
    return {url:'https://www.thailandtravel.or.jp/'+slug+'/',title,local:aliases[0],
      matches:read=>read?.title?.split('|')[0].trim()===title&&
        read.text.split('\n').slice(0,8).some(s=>s.trim()===area)&&
        read.text.split('\n').slice(0,8).some(s=>s.trim()===latin||s.trim().startsWith(latin+' '))};
  }
}

export function travelTopics(value){
  const query=publicQuery(value);
  if(!query)return;
  const {cities,labels,interest}=query;
  return cities.map(city=>topicFor(city,interest,labels));
}
export const venueTopic=(city,labels)=>createHash('sha256')
  .update(JSON.stringify(['qd.venues.1',city,labels])).digest('hex');
function topicFor(city,interest,labels){
  return {city,interest,key:venueTopic(city,labels)};
}

// A specific sightseeing theme or a request for suggestions is sufficient.
// A date and destination alone still start the ordinary travel conversation.
export function wantsPlaces(question,topics){
  return /攻略|推荐|值得|有哪些|景点|怎么玩|好玩|去处|看什么|suggest|recommend|places to visit|things to do/iu.test(question)||
    topics.some(t=>t.city==='只见线'||!!t.interest&&t.interest!==interests.lunar);
}

// Derive eligibility from the committed turn and its real note, not an IPC
// option. A More request may only continue an unambiguous public discovery
// turn. Seen labels are used locally, never as lookup keys or contributions.
export function travelRequest(note,input,discovery){
  const s=note?.studio;
  const turn=s?.turns.find(t=>t.id===input.requestId);
  if(!turn||turn.stopped||turn.dismissed||turn.result||turn.mode!==input.mode||turn.question!==input.question||
    !['ideas','explore'].includes(turn.mode)&&!(discovery&&turn.mode==='consult')||s.kind!=='travel'&&input.interpret?.scope!=='note'||
    s.dates?.start||s.work?.refs?.length||s.clips?.length||s.collected?.length||note.projectTripPlan?.days?.length||
    turn.reference||turn.bookingFor||turn.workspace||turn.media||turn.originalId||turn.operation||
    input.direct||input.workspace||input.imageIds||input.pictures||input.recognizeOriginal||
    input.channel||input.work||input.operation||input.flight||input.planBrief||input.interpret?.itinerary||
    input.interpret&&!['note','travel','trip'].includes(input.interpret.scope))return;
  if(s.trip?.start||s.trip?.days||s.trip?.companions&&!/^(?:待定|稍后确定|稍后决定|未定)$/.test(s.trip.companions))return;
  let question=turn.question,originMode=turn.mode;
  if(turn.expansion||input.expandIdeas){
    if(!turn.expansion||turn.mode!=='ideas'||input.interpret||!Array.isArray(input.expandIdeas?.seen)||
      !['再推荐一些没看过的地点。','再推荐一批没看过的地点，每处一句玩法。'].includes(turn.question)||
      !input.expandIdeas.seen.length||s.turns.at(-1)!==turn||turn.updateView!=='ideas')return;
    const base=s.turns.slice(0,-1).reverse().find(t=>!t.expansion);
    if(!base?.result?.catalog||base.stopped||base.dismissed||base.reference||base.media||base.workspace||
      base.operation||base.originalId||(base.basedOnBrief??0)!==(turn.basedOnBrief??0)||(base.basedOnPlan??0)!==(turn.basedOnPlan??0)||
      !['ideas','explore'].includes(base.mode))return;
    question=base.question;
    originMode=base.mode;
  }
  // In the Explore search field a bare, listed destination has an explicit
  // meaning. Never infer a public query from a place name in an ordinary note.
  if(s.kind==='travel'&&originMode==='explore'&&typeof question==='string'&&question.length<=64){
    const label=normalizeScope(question).replace(/[.!?。]+$/u,'').trim();
    const local=label.replace(countryPrefix,'').trim();
    if(broad.has(label)||atlasLabels.has(label)||atlasLabels.has(local))question=label+'旅行攻略';
  }
  let topics;
  if(discovery){
    // The only information used for a background refresh is a closed
    // public destination + standard labels. Never send a mood or raw text.
    if(input.expandIdeas||turn.expansion||input.interpret||question!==discovery.question)return;
    const query=browseQuery(question,discovery.area);
    if(!query){
      const initial=travelTopics(question);
      if(s.turns.length!==1||initial?.length!==1||!broad.has(initial[0].city)&&!atlasLabels.has(initial[0].city))return;
      topics=initial;
    }else{
      if(!query.city||!query.labels.length||query.labels.some(t=>!interests[t]))return;
      topics=[topicFor(query.city,query.labels.map(t=>interests[t]).join('、'),query.labels)];
    }
  }else topics=travelTopics(question);
  if(s.trip?.when&&!/^(待定|稍后确定|未定)$/u.test(s.trip.when)&&
    !(/^(过年|春节|农历新年)$/u.test(s.trip.when)&&topics?.every(t=>t.interest.includes(interests.lunar))))return;
  if(!topics||s.trip?.destination&&!topics.every(t=>matchesCity(t.city,s.trip.destination)))return;
  return topics;
}

export function outlineRequest({days,statements,area}){
  const q=statements.join('\n');
  if(!Number.isInteger(days)||days<1||days>21||
    /不去|不要去|不想去|不想玩|别去|排除|避开|不泡|不要温泉|不要雪|取消|只去|只在|不要推荐|不要安排|不排行程|except|avoid|instead of/i.test(q))return;
  const all=statements.flatMap(publicAreas);
  const explicit=area?publicAreas(area):[];
  if(!all.length)all.push(...explicit);
  if(!all.length||new Set(all.map(t=>t.country)).size>1||area&&(!explicit.length||
    !explicit.some(t=>all.some(a=>a.city===t.city||t.city===a.country))))return;
  const byCity=new Map();
  for(const item of all){
    if(item.city===item.country)continue;
    const first=byCity.get(item.city);
    byCity.set(item.city,{...item,brief:item.brief||!!first?.brief,round:item.round||!!first?.round,asked:item.asked||!!first?.asked});
  }
  if(!byCity.size||byCity.size>4||byCity.size>days)return;
  const places=[...byCity.values()];
  const gate=places.find(t=>t.round)??places[0];
  if(gate.round&&gate!==places[0])places.unshift(...places.splice(places.indexOf(gate),1));
  // A holiday is a window, never evidence of an event or of opening hours.
  const labels=themes.filter(([name,re])=>name!=='lunar'&&q.search(re)>=0).map(([name])=>name);
  const snow=labels.includes('snow')||/滑雪|雪场|打雪仗/.test(q);
  const spa=labels.includes('onsen');
  const mountains=places.every(t=>['大阪','京都','神户','名古屋','奈良','东京','金泽'].includes(t.city));
  if((snow||spa)&&mountains&&days>=places.length+3&&!/只玩|不出|市内|不要离开|不想出/.test(q)){
    // Adjacency selects regional indices. No itinerary, venue IDs, hotel,
    // transport, prices or day counts are stored in the gateway table.
    const nearby=gate.city==='东京'?['白马']:days>=7&&snow?['飞驒高山','奥飞驒']:
      snow?['神锅高原']:['城崎'];
    for(const city of nearby.slice(0,4-places.length))places.push({city,extra:true});
  }
  const keys=[];
  const add=(city,tags=[])=>{
    const topic={city,key:createHash('sha256').update(JSON.stringify(['qd.venues.1',city,tags])).digest('hex')};
    keys.push(topic);
    return topic;
  };
  for(const p of places)p.base=add(p.city);
  for(const p of places){
    if(keys.length>=4)break;
    const tags=labels.filter(t=>!['snow','onsen'].includes(t)||!places.some(v=>v.extra));
    if(tags.length)p.theme=add(p.city,tags.slice(0,2));
  }
  return {days,keys,places,snow,spa,gate};
}
