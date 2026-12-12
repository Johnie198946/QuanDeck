import type {TripItem} from '../tripPlan';
import type {GoogleNotePoint,GoogleNoteRoute} from '../noteMap';
import {atlasNoteMap} from './confirmedRoute';
import {combinedMap} from './replyMapLayers';
import {savedMapContent} from './receiptMapData';

export function tripItemMap(item:TripItem) {
  const {places,routes}=savedMapContent(item.body);
  // Old collections may also store the first linked coordinate as the primary place.
  // Prefer its manually edited name over the same coordinate in the original excerpt.
  const saved=item.place;
  const primary=saved && Number.isFinite(saved.lat) && Math.abs(saved.lat)<=90 &&
    Number.isFinite(saved.lon) && Math.abs(saved.lon)<=180 ? saved : undefined;
  const pins=primary ? [primary,...places.filter(p=>p.lat!==primary.lat || p.lon!==primary.lon)] : places;
  if(item.routeAtlas)return atlasNoteMap(item.routeAtlas.route);
  return combinedMap(item.map,pins,routes);
}

export function tripMapData(items:TripItem[],days:TripItem[][]=[]) {
  const maps=new Map(items.map(item=>[item.id,tripItemMap(item)]));
  const routes:GoogleNoteRoute[]=[];
  for(const map of maps.values())if(map)routes.push(map);

  // Keep the planner's transit links between adjacent single stops.
  // A material with multiple stops already carries its own route or is a set of ideas.
  for(const day of days) {
    let previous:GoogleNotePoint|undefined;
    for(const item of day) {
      const stops=maps.get(item.id)?.stops;
      const point=stops?.length===1 ? stops[0] : undefined;
      if(previous && point)routes.push({from:previous,to:point,mode:'transit'});
      previous=point;
    }
  }
  return combinedMap(undefined,[],routes);
}
