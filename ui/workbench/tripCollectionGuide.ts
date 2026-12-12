import {respectManualTripEdits} from '../../src/data/tripSchedule';
import {tripIdeaFromSource, type TripItem, type TripPlan, type TripSource} from '../../src/data/tripPlan';

export function tripWithCollection(plan:TripPlan,sources:TripSource[]):TripPlan {
  const bySource=new Map(sources.map(source=>[source.id,source]));
  function restore(item:TripItem) {
    const source=item.sourceId ? bySource.get(item.sourceId) : undefined;
    if(item.map || !source?.map || item.body!==source.text)return item;
    return {...item,map:source.map,title:item.title===source.originalTitle?source.title:item.title,
      images:item.images.length ? item.images : source.images};
  }
  const ideas=plan.ideas.map(restore);
  const days=plan.days.map(day=>{
    const items=day.items.map(restore);
    return items.some((item,i)=>item!==day.items[i])?{...day,items}:day;
  });
  const restored=ideas.some((item,i)=>item!==plan.ideas[i])||days.some((day,i)=>day!==plan.days[i]);
  const represented=new Set([...plan.ideas,...plan.days.flatMap(day=>day.items)].map(item=>item.sourceId));
  const hidden=new Set(plan.hiddenSourceIds);
  const additions=sources.flatMap(source=>{
    if(represented.has(source.id)||hidden.has(source.id)||(!source.text.trim()&&!source.images.length))return [];
    represented.add(source.id);
    return [tripIdeaFromSource(source)];
  });
  return additions.length || restored ? {...plan,days,ideas:[...ideas,...additions]} : plan;
}

// Keep untouched collection entries live. Only user edits, placements and order belong to the plan.
export function tripAfterEdit(stored:TripPlan,displayed:TripPlan,edited:TripPlan):TripPlan {
  edited=respectManualTripEdits(displayed,edited);
  const savedIds=new Set(stored.ideas.map(item=>item.id));
  const live=new Set(displayed.ideas.filter(item=>!savedIds.has(item.id)));
  const remaining=new Set([...edited.ideas,...edited.days.flatMap(day=>day.items)].map(item=>item.sourceId));
  const hidden=new Set(stored.hiddenSourceIds);
  for(const item of [...displayed.ideas,...displayed.days.flatMap(day=>day.items)]){
    if(item.sourceId && !remaining.has(item.sourceId))hidden.add(item.sourceId);
  }
  const newIndexes=new Map(edited.ideas.map((item,i)=>[item.id,i]));
  const oldOrder=displayed.ideas.flatMap(item=>newIndexes.has(item.id)?[newIndexes.get(item.id)!]:[]);
  const reordered=oldOrder.some((index,i)=>i>0 && index<oldOrder[i-1]);
  return {...edited,ideas:reordered?edited.ideas:edited.ideas.filter(item=>!live.has(item)),
    ...(hidden.size && {hiddenSourceIds:[...hidden]})};
}
