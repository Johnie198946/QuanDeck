import {readFileSync,existsSync} from 'node:fs';
import {areaOf,stopName} from './travel-query.mjs';
import {createNameIndex,requestedSpelling,placeName,publicLabel} from './travel-place-names.mjs';
import links from './travel-place-links.json' with {type:'json'};
import {guideLookup} from './travel-guide-routing.mjs';

const subjects=new Map(links.places.map(row=>[row.region+'|'+row.name,row]));
const articles=new Map(links.places.map(row=>[row.source,row]));

export function linkedSubject(name,region){
  const hit=resolveName(name,region,false);
  const place=hit?.items.length===1&&hit.items[0];
  return place?.region&&subjects.get(place.region+'|'+place.name);
}

// The original public article and its verified entity must agree. A
// different map object ID alone can be a separate entrance or a building.
export function mapIdentity(card,open){
  const link=articles.get(card.source);
  if(!link||!open)return;
  // A tagged sub-building or an adjacent site may share the parent Q ID.
  if(link.related&&open.source==='https://www.openstreetmap.org/'+link.related.ref)return false;
  if(!open.entity)return;
  if(open.entity!==link.q)return false;
  if(link.region===card.region&&(!link.osm||open.source==='https://www.openstreetmap.org/'+link.osm.ref))return true;
}

// Every external lookup still has to pass the name-digest allowlist.
export const {resolveName,directLookup,providerName}=createNameIndex(()=>{
  const bundled=new URL('./dist/travel/atlas-subjects.json',import.meta.url);
  const source=new URL('../../src/data/atlasSubjects.json',import.meta.url);
  const file=existsSync(source)?source:bundled;
  if(!existsSync(file))return [];
  return JSON.parse(readFileSync(file,'utf8'));
});

export function placeLookup(value,region,allow,local=''){
  const exact=allow.approved('name',stopName(value))||local&&allow.approved('name',stopName(local));
  const resolved=resolveName(value,region,!exact)||local&&resolveName(local,region,!exact);
  const keys=new Set();
  if(exact)keys.add(exact);
  for(const candidate of resolved?.items??[]){
    const key=guideLookup(candidate,allow)||
      [candidate.name,...candidate.forms].map(form=>allow.approved('name',stopName(form))).find(Boolean);
    if(key&&(!exact||resolved.items.length>1))keys.add(key);
  }
  return {keys:[...keys].slice(0,4),...resolved};
}

export function catalogSpelling(value,region,allow){
  const named=directLookup(value,region);
  if(named?.items.length>1){
    const keys=[...new Set(named.items.flatMap(p=>placeLookup(p.name,p.area,allow).keys))];
    if(keys.length)return {keys:keys.slice(0,4),city:named.area,named:true,preferred:areaOf(region),
      target:{primary:named.primary,named:named.items.map(p=>p.name)}};
  }
  const term=named?.items.length===1?named.primary:requestedSpelling(value)||value;
  const match=placeLookup(term,named?.area||region,allow);
  if(!match.items?.length||!match.keys.length)return;
  return {keys:match.keys,city:named?.area||match.items[0].area,named:true,preferred:areaOf(region),
    ...(match.approximate||named?.approximate)&&{suggested:match.items[0].name}};
}

// Exact aliases are confined to manual lookup. No nickname or free text
// leaves the device. Resolve every public token under this request's limits.
export function manualName(question,area,gate,allow){
  const request=question.normalize('NFKC').trim()
    .replace(/(?:只|仅)(?:查询|搜索|使用|查|搜|用|在)?(?:本机(?:地图)?|openstreetmap|osm|云库)|(?:禁止|不要|不)联网|断网|离线(?:查|模式)?/giu,'')
    .replace(/[\s,!?。]/gu,'').replace(/^(?:请|帮我)?(?:查询|查一下|查|搜索|搜|找一下|找)/u,'')
    .replace(/環球/gu,'环球');
  const scope=areaOf(area);
  if(/^(?:日本(?:大阪)?的?环球影城|大阪的?(?:日本)?环球影城|(?:大阪的?)?USJ|ユニバーサル・スタジオ・ジャパン|UniversalStudiosJapan)$/iu.test(request)||
    scope==='大阪'&&request==='环球影城'){
    return {manual:{city:'大阪',exact:{name:'日本环球影城',local:'ユニバーサル・スタジオ・ジャパン',
      source:'https://www.openstreetmap.org/relation/5695002'}}};
  }
  if(!allow.cloud)return;
  const station=request.match(/^(?:日本)?(京都|东京|東京)的?火[车車]站$/u);
  if(station)return catalogSpelling(station[1]+'站',area,gate);
  if(/^(?:日本)?京都的?伏[见見][稻稲]荷$/u.test(request)||
    scope==='京都'&&/^伏[见見][稻稲]荷$/u.test(request))return catalogSpelling('伏见稻荷大社','京都',gate);
  const park=request.match(/^(?:日本|中国)?(?:(东京|東京|上海|香港)的?)?迪[士斯]尼(?:度假区)?$/u);
  if(!park)return;
  const city=park[1]?.replace('東京','东京')||scope;
  if(!['东京','上海','香港'].includes(city)||request.startsWith('中国')&&city==='东京'||
    request.startsWith('日本')&&city!=='东京')return;
  const names=city==='东京'?['东京迪士尼乐园','东京迪士尼海洋']:[city+'迪士尼乐园'];
  const keys=names.map(name=>gate.approved('name',stopName(name))).filter(Boolean);
  // The two Tokyo parks are indexed under Chiba. The marketing name
  // identifies the parks but does not override the published location.
  return {keys,city:city==='东京'?'千叶':city,named:true};
}

// Only a bounded, public full name from a structured pick reaches the MCP.
// A geographic alias can choose an administrative scope, never a URL or ID.
export function localLookups(place){
  const [,name,region,,,,local]=place;
  const area=areaOf(region);
  if(!area||!publicLabel.test(name))return [];
  const known=resolveName(name,region);
  const items=known?.items??[];
  const queries=items.map(p=>({area:p.area==='富山'&&placeName(p.name,region)?'富山県':area,
    name:p.native||p.name,limit:6}));
  if(!queries.length||!known?.approximate&&!placeName(name,region)&&!queries.some(q=>q.name===name))
    queries.unshift({area,name,limit:6});
  if(!known?.approximate&&!placeName(name,region)&&local&&publicLabel.test(local)&&!queries.some(q=>q.name===local))
    queries.push({area,name:local,limit:6});
  // The installed MCP matches complete labels, not transliterations. Give
  // it a reviewed local spelling and an English one when available. Never
  // submit the misspelling or a label shared by two indexed subjects.
  const subject=items.length===1&&items[0];
  if(subject?.region?.startsWith('日本·')){
    const aliases=subject.forms.filter(v=>publicLabel.test(v)&&!queries.some(q=>q.name===v)&&
      resolveName(v,region,false)?.items[0]===subject);
    const alternate=aliases.find(v=>/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(v))??
      aliases.find(v=>/\p{Script=Han}/u.test(v));
    const roman=aliases.find(v=>/^[a-z]/iu.test(v));
    for(const v of [alternate,roman,...aliases]){
      if(v&&!queries.some(q=>q.name===v))queries.push({area,name:v,limit:6});
      if(queries.length>=3)break;
    }
  }
  return queries.slice(0,3);
}
