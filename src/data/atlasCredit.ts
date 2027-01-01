import edits from './atlasCreditChanges.json';
import type {TravelPhotoRef} from './travelStudio';

const changes=new Map(edits.map(entry=>[entry.url,entry]));
const fields=['caption','credit','lic','license'] as const;

// A correction describes one exact published file and source, never
// another picture of the same venue. Do not overwrite a newer receipt.
function edition(photo:TravelPhotoRef){
  const row=changes.get(photo.url);
  if(row?.page===photo.page)return row;
}
export function atlasCredit<T extends TravelPhotoRef>(photo:T):T{
  const row=edition(photo);
  if(!row||!Object.keys(row.change).length||fields.some(k=>row.was[k]!==undefined&&row.was[k]!==photo[k]))return photo;
  return {...photo,...row.change};
}
export function atlasBadge(photo?:TravelPhotoRef){
  return photo?edition(photo)?.badge:undefined;
}
