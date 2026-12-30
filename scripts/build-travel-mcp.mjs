// Package only the public vocabulary and integrity pins in the online image.
// No note text, venue records, user data or matching heuristics are exported.
import {readFileSync, writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {atlasLabels,broad,interests,queryAreas} from '../desktop/app/travel-query.mjs';
import {checked} from '../desktop/app/travel-recommendations.mjs';
import publications from '../desktop/app/travel-publications.json' with {type:'json'};

export function publicMenu(){
  const {lunar,...labels}=interests;
  const areas=[...new Set([...atlasLabels,...broad.keys()].flatMap(s=>queryAreas(s)))].sort();
  return {areas,topics:[...Object.keys(labels),'shortwalk','quiet'].sort(),
    listings:{recorded:Date.parse(checked)/1000,keys:publications.keys,checks:publications.checks.map(([id])=>id)}};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const dest=new URL('../online/travel_mcp_menu.json',import.meta.url);
  const body=JSON.stringify(publicMenu(),null,2)+'\n';
  if(process.argv.includes('--check')){
    if(readFileSync(dest,'utf8')!==body)throw Error('Run node scripts/build-travel-mcp.mjs after changing the public travel vocabulary.');
  }else writeFileSync(dest,body);
}
