import {createHash} from 'node:crypto';
import venues from './travel-recommendations.json' with {type:'json'};
export const checked='2026-12-28';
const normalize=s=>s.normalize('NFKC').toLowerCase().replace(/\s+/gu,'');
export const batches=[];
const index=venues.map(({aliases,listing,also,...venue},i)=>{
  if(i%6===0)batches.push([]);
  const card={...venue,photo:null,fee:'',hours:'',feeSource:'',hoursSource:''};
  batches.at(-1).push(card);
  return {aliases:aliases.map(normalize),card,listing,also};
});
for(const batch of batches){
  const key=createHash('sha256').update('QuanDeck/public/japan/v1/'+checked+'/'+JSON.stringify(batch)).digest('hex');
  for(const card of batch)card.key=key;
}
