import {recalled} from './travel-catalog.mjs';
import {queryPlaces} from './travel-search.mjs';
import {publicationCards} from './travel-recommendations.mjs';
import {venueIdentity} from './travel-place-keys.mjs';

// A group is independent of the others. Keep a single append-only set for
// this turn so venue1 / venueRef1 never acquire a different meaning between
// previews. A shared publisher page alone does not identify a branch.
export async function readPlaceGroups(input,scope,choice,directory,signal,onLookup,onBatch){
  if(scope.more||input.expandIdeas||scope.question!==input.question)return;
  const cards=new Map();
  let batch,failed=false;
  const jobs=choice.groups.map(async group=>{
    const hit=group.publication?
      {rows:await publicationCards(input.question,directory,signal,onLookup,group)}:
      await queryPlaces(scope.catalog,{},signal,undefined,onLookup,group);
    if(signal.aborted)return;
    if(hit.unavailable){failed=true;return}
    const before=cards.size;
    for(const card of hit.rows){
      const identity=venueIdentity(card);
      if(!cards.has(identity))cards.set(identity,card);
    }
    if(cards.size===before)return;
    batch=recalled(input,[{city:choice.city}],[...cards.values()]);
    batch.catalog.search=true;
    batch.shape.answer=choice.city+' · 已找到 '+cards.size+' 处，可以先看感兴趣的地点。';
    onBatch(batch);
  });
  // This join controls cleanup and the final receipt only. Every valid
  // arrival is visible above, even when another group times out.
  const settled=await Promise.allSettled(jobs);
  if(batch)return batch;
  signal.throwIfAborted();
  const error=settled.find(r=>r.status==='rejected');
  if(error)throw error.reason;
  if(failed)return {unavailable:true};
}
