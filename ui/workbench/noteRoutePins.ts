import { readTravelRoute } from '../../src/data/travelRoute';
import type { NoteExpansion } from '../../src/data/knowledgeNotes';
import type { ReadingItinerary, ReadingStop } from './readingPlace';

export function itineraryKey(route: ReadingItinerary) {
  return JSON.stringify([route.roadTrip, route.stops.map(s => [s.label, s.lat, s.lon, s.placeId, s.travelMode, s.address, s.url, s.kind, s.days])]);
}

// Older versions inserted a pin link in place of a route figure. Only restore
// the rich view if a single saved answer describes exactly that sequence.
export function legacyAnswerRoutes(answers: readonly NoteExpansion[]) {
  const routes = new Map<string,string>();
  for (const answer of answers) {
    if (!answer.insertedIntoBodyAt) continue;
    for (const hit of answer.answer.matchAll(/^```quandeck-route[^\S\n]*\n([\s\S]*?)\n```[\t ]*$/gm)) {
      try {
        const route = readTravelRoute(JSON.parse(hit[1]));
        const points = new Map(route.stops.map(({id,label,lat,lon,placeId}) => [id,{label,lat,lon,placeId}]));
        const stops: ReadingStop[] = [];
        let previous: string | undefined;
        let disconnected=false;
        for (const leg of route.legs) {
          if (previous && previous!==leg.from) { disconnected=true; break; }
          if (!stops.length) stops.push({...points.get(leg.from)!});
          stops[stops.length-1].travelMode=leg.mode??'transit';
          stops.push({...points.get(leg.to)!});
          previous=leg.to;
        }
        if (disconnected) continue;
        if (!stops.length) stops.push(...points.values());
        const key=itineraryKey({stops,roadTrip:stops[0]?.travelMode==='driving'});
        routes.set(key,routes.has(key) && routes.get(key)!==hit[0] ? '' : hit[0]);
      } catch { /* An unrecognized route keeps its original pin link. */ }
    }
  }
  return routes;
}
