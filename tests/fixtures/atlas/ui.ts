import pages from './travel-atlas.json';
import {places} from './travel-index.json';
import type {AtlasRow} from '../../../src/data/tripAtlas';

// Renderer unit tests supply already resolved rows. Native tests independently
// verify lookup, expiry and membership selection through the search transport.
const pagesBySource=new Map(Object.values(pages).flat().map(r=>[r.source,r]));
export const rows=Object.values(places).map(value=>{
  const row=typeof value==='string'?pagesBySource.get(value)!:value;
  return {...row,recorded:Math.floor(Date.now()/1000)-60} as AtlasRow;
});
export const byName=(name:string)=>rows.find(r=>r.name===name)!;
export const springs=['福地温泉','山中温泉','野泽温泉','三朝温泉','下吕温泉','乳头温泉乡'].map(byName);
