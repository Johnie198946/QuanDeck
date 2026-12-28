// Historical public pages exercise transport and expiry. Test imports only.
import {readFileSync} from 'node:fs';
import {freshPlace} from '../../../desktop/app/travel-query.mjs';
let pages;
let index,bySource;
function loadAtlas(){
  index??=JSON.parse(readFileSync(new URL('./travel-index.json',import.meta.url),'utf8'));
  pages??=JSON.parse(readFileSync(new URL('./travel-atlas.json',import.meta.url),'utf8'));
}
export function fixturePage(keys,page=0,now=Date.now()/1000){
  if(!Array.isArray(keys)||!keys.length||keys.length>4||new Set(keys).size!==keys.length||
    !keys.every(k=>typeof k==='string'&&/^[0-9a-f]{64}$/.test(k))||
    !Number.isInteger(page)||page<0||page>31)return;
  try{
    loadAtlas();
    bySource??=new Map(Object.values(pages).flat().map(row=>[row.source,row]));
    const items=[];
    for(const key of keys){
      const group=index.topics[key];
      if(!group&&!pages[key])return;
      const raw=group?group.map(id=>{
        const row=index.places[id];
        return typeof row==='string'?bySource.get(row):row;
      }):pages[key];
      const live=raw.filter(v=>v&&freshPlace(v,now));
      if(!live.length)return;
      for(const row of live.slice(page*6,page*6+6))items.push({...row,key,atlas:1});
    }
    return {items:structuredClone(items)};
  }catch{return}
}

import {buildTopics} from '../../../scripts/build-travel-topics.mjs';
let topics,venues;
function build(){
  loadAtlas();
  bySource??=new Map(Object.values(pages).flat().map(row=>[row.source,row]));
  venues=new Map(Object.entries(index.places).map(([id,r])=>[id,{id,...typeof r==='string'?bySource.get(r):r}]));
  topics=new Map();
  const built=buildTopics([...venues.values()]);
  for(const [key,id] of built.entries){
    if(!topics.has(key))topics.set(key,[]);
    topics.get(key).push(venues.get(id));
  }
}
export const fixtureCatalog={
  search(keys,signal,page=0){
    signal?.throwIfAborted();
    if(!topics)build();
    const now=Math.floor(Date.now()/1000);
    const items=keys.flatMap(key=>{
      const group=topics.get(key);
      if(!group)return fixturePage([key],page,1798500000)?.items??[];
      return group.slice(page*6,page*6+6).map(row=>({...row,key,atlas:1}));
    }).map(row=>({...row,recorded:now-60}));
    return {items:structuredClone(items)};
  }
};
export const fixtureRows=request=>fixtureCatalog.search(request.keys.map(t=>t.key)).items;
