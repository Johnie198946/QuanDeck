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
