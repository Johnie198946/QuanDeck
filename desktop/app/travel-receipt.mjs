import {entryHours,commonHours} from './travel-admission.mjs';
import { publicKnowledgeUrl } from './knowledge-source.mjs';

export function publicLink(value) {
  if (typeof value !== 'string') return '';
  try { return publicKnowledgeUrl(value.trim(), {agentReference:true}).href } catch { return '' }
}
const text = (s,n=260) => typeof s === 'string' ? s.trim().slice(0,n) : '';
const list = v => Array.isArray(v) ? v : [];
const rows = (v,n=40) => list(v).filter(Array.isArray).slice(0,n);
const id = v => typeof v === 'string' && /^[a-zA-Z0-9_.-]{1,64}$/.test(v) && !Object.hasOwn(Object.prototype,v) ? v : '';
const lines = v => list(v).slice(0,30).map(x=>text(x,420)).filter(Boolean);
const coordinate = (value,max) => Number.isFinite(value) && Math.abs(value)<=max ? value : null;
function distinct(values) {
  const used = new Set();
  return values.filter(v => v[0] && !used.has(v[0]) && used.add(v[0]));
}
function readSources(value) {
  return distinct(rows(value,140).map(([key,title,url])=>[id(key),text(title,180),publicLink(url)]).filter(r=>r[2]));
}
// Read only complete, flat rows. Partial JSON never becomes a receipt.
function previewRows(snapshot,field) {
  if(typeof snapshot!=='string')return [];
  const start=snapshot.slice(0,16000).match(field);
  if(!start)return [];
  const rest=start.input.slice(start.index+start[0].length);
  const source=/\s*\[\s*"(?:\\.|[^"\\])*"(?:\s*,\s*"(?:\\.|[^"\\])*"){2,6}\s*\]\s*,?/y;
  const values=[];
  for(let row;values.length<36&&(row=source.exec(rest));){
    try{values.push(JSON.parse(row[0].replace(/,$/,'')))}catch{break}
  }
  return values;
}
export function previewSources(snapshot) {
  return readSources(previewRows(snapshot,/"sources"\s*:\s*\[/).filter(r=>r.length===3));
}
// Only the top-level picks array can stream incomplete strings. An escape
// or surrogate split between deltas stays hidden until the next snapshot.
function previewPicks(rest) {
  const ideas=[];
  const token=/^"((?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*)(")?/;
  while(ideas.length<3&&rest.startsWith('[')){
    const fields=[];
    rest=rest.slice(1).trimStart();
    for(let i=0;i<7;i++){
      const match=token.exec(rest);
      if(!match)break;
      fields.push(JSON.parse('"'+match[1]+'"').replace(/[\uD800-\uDBFF]$/,''));
      if(!match[2])break;
      rest=rest.slice(match[0].length).trimStart();
      if(!rest.startsWith(','))break;
      rest=rest.slice(1).trimStart();
    }
    const [name,play,region]=fields;
    if(!text(name))break;
    ideas.push(['p'+(ideas.length+1),text(name,130),text(region,95),text(play,840)]);
    const next=rest.match(/^\]\s*,\s*/);
    if(!next||!text(play)||!text(region))break;
    rest=rest.slice(next[0].length);
  }
  return ideas;
}
export function previewIdeas(snapshot) {
  const picks=typeof snapshot==='string'&&snapshot.slice(0,16000).match(/^\s*(?:\x60{3}(?:json|quandeck-travel)?\s*)?\{\s*(?:"area"\s*:\s*"(?:[^"\\\x00-\x1f]|\\.){0,640}"\s*,\s*)?"picks"\s*:\s*\[\s*/i);
  if(picks)return {sources:[],ideas:previewPicks(picks.input.slice(picks[0].length))};
  const sources=previewSources(snapshot);
  const ids=new Set(sources.map(r=>r[0]));
  // These text-only rows cannot trigger a lookup, favorite or plan edit.
  const ideas=distinct(previewRows(snapshot,/"places"\s*:\s*\[/)
    .filter(r=>r.length>=5&&(!r[5]||ids.has(r[5]))&&text(r[1])&&text(r[4]))
    .map(([key,name,region,,summary])=>[id(key),text(name,130),text(region,95),text(summary)]));
  return {sources,ideas};
}
const modes = new Set(['visit','train','bus','flight','walk','car','bike','boat']);
function date(value){
  const d = text(value);
  return /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) &&
    new Date(d).toISOString().startsWith(d) ? d : '';
}
// Convert a provider's answer to bounded display data. Keep prose, but never make
// up a source, location, confirmation, run date or price when a field is absent.
export function readTravelReceipt(v) {
  if(!v || typeof v !== 'object') return;
  const sources = readSources(v.sources);
  const sourceIds = new Set(sources.map(s=>s[0]));
  const refs = raw => [...new Set((Array.isArray(raw)?raw.join(','):text(raw,500)).split(/[,，、;；\s]+/).filter(x=>sourceIds.has(x)))].join(',');
  const places = distinct(rows(v.places,36).map(([key,name,region,kind,play,ids,local,lon,lat,photo,page])=>
    [id(key),text(name,130),text(region,95),text(kind,52),text(play,840),refs(ids),text(local,140),
     coordinate(lon,180),coordinate(lat,90),publicLink(photo),publicLink(page)]).filter(r=>r[1]));
  const byPlace = new Set(places.map(p=>p[0]));
  const profiles = places.map(([key,,,,,ids])=>{
    const p=list(v.profiles).find(q=>q?.id===key) || {};
    const slots=entryHours(p.entryHours,sources);
    const photos=list(p.photos).slice(0,12)
      .map(t=>Array.isArray(t)?t:[t?.url,t?.page,t?.caption,t?.credit])
      .map(([url,page,caption,credit])=>({
      url:publicLink(url),page:publicLink(page),caption:text(caption,100),credit:text(credit,100)
    })).filter(x=>x.page && x.url);
    return {id:key, address:text(p.address), intro:text(p.intro,650), history:text(p.history,500),
      play:text(p.play,900), season:text(p.season), hours:text(p.hours,380), fee:text(p.fee,380),
      transport:text(p.transport,550), booking:text(p.booking,350), tips:text(p.tips,420),
      sources:refs([ids,refs(p.sources),...slots.map(r=>r[0])]), photos,
      ...(slots.length?{entryHours:slots,admission:commonHours(slots)}:{}),
      aliases:list(p.aliases).slice(0,2).map(s=>text(s,55)).filter(Boolean),
      albums:list(p.albums).map(publicLink).filter(Boolean).slice(0,5),
      links:rows(p.links,6).map(([title,url])=>[text(title,80),publicLink(url)]).filter(x=>x[0]&&x[1])}
  });
  const events = arr => rows(arr,24).filter(e=>text(e[3])).map(e=>{
    const reference = refs(e[8]);
    return [text(e[0],12),text(e[1],12),modes.has(e[2])?e[2]:'visit',text(e[3],160),text(e[4],160),
      text(e[5],160),text(e[6],1000),byPlace.has(e[7])?e[7]:'',reference,
      reference && ['dated','reference'].includes(e[9]) ? e[9] : 'plan',text(e[10]),text(e[11],400),
      ...(e[12]||e[13]?[text(e[12],40),text(e[13],40)]:[])];
  });
  const days=list(v.days).slice(0,60).map(d=>({name:text(d?.name,120),base:text(d?.base),food:text(d?.food),
    tip:text(d?.tip,480),events:events(d?.events)}));
  const tables=list(v.tables).filter(o=>Number.isInteger(o?.index)&&Number.isInteger(o.image)).slice(0,20).map(t=>({
    index:t.index,image:t.image,label:text(t.label),printed:text(t.printed),directions:rows(t.directions,6)
      .map(([direction,times])=>[text(direction,100),lines(times).filter(s=>/^([01]\d|2[0-3]):[0-5]\d$/.test(s))])
  }));
  const legs=events(v.legs);
  const flights=rows(v.flights,24).map(f=>[...Array.from({length:8},(_,i)=>text(f[i])),refs(f[8])]).filter(f=>f[0]&&f[1]);
  return {answer:text(v.answer,6000),title:text(v.title,160),area:text(v.area,160),document:text(v.document,65000),
    assumptions:lines(v.assumptions),check:lines(v.check),start:date(v.start),days,sources,places,profiles,legs,flights,tables};
}
