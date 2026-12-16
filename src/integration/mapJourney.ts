import type {JourneyQuery,JourneyReply} from '../data/noteTimetable';

// A road reference is only a visual aid. Never send a car's duration, fare,
// or directions to the itinerary, the transit timetable, or the Agent.
export async function mapJourney(get:(input:JourneyQuery)=>Promise<JourneyReply>, input:JourneyQuery):Promise<JourneyReply> {
  const trip=await get(input);
  if(input.mode!=='transit'||input.transitMode!=='BUS'||trip.routes?.length||trip.source!=='Google Maps')return trip;
  try {
    const road=await get({from:input.from,to:input.to,mode:'driving',googleOnly:true});
    const path=road.routes.find(r=>r.routeLabels?.includes('DEFAULT_ROUTE'))??road.routes[0];
    if(road.source==='Google Maps' && (path?.polyline?.geoJsonLinestring?.coordinates?.length??0)>2){
      return {source:'Google Maps',roadReference:true,routes:[{polyline:path.polyline}]};
    }
  } catch { /* Keep the original transit response and its missing segment. */ }
  return trip;
}
