import { sessionValues } from '../../../src/integration/protectedStorage';
import { noteMarkdownSections } from '../../../src/data/maps/noteMarkdownSections';
import { bodyMapLinks, parseItinerary, linkedPlace, type ReadingLocation, type ReadingPlace } from '../../../src/data/maps/readingPlace';

const recentPlacePrefix = 'quandeck.preview.reading-place.v1.';
function stopKey(place: ReadingPlace) { return JSON.stringify([place.label,place.address,place.lat,place.lon,place.url]); }
export function rememberReadingLocation(noteId: string, location: ReadingLocation) {
  if (!location.place) return;
  try {
    sessionValues.setItem(recentPlacePrefix+noteId, JSON.stringify({id: location.itinerary?.id, stop: stopKey(location.place), url: location.place.url}));
  } catch { /* The Markdown still carries the complete itinerary when storage is unavailable. */ }
}
export function preferredReadingLocation(noteId: string, body: string): ReadingLocation {
  // A stored place can only select a link still present in the document.
  if (!body.includes('http')) return {};
  let recent: {id?:string;stop?:string;url?:string} | undefined;
  try { recent = JSON.parse(sessionValues.getItem(recentPlacePrefix+noteId) ?? 'null'); } catch { /* Start at the first place. */ }
  let first: ReadingLocation | undefined;
  const prose=body.includes('quandeck-route') ? Array.from(noteMarkdownSections(body)).filter(section=>section.kind==='text').map(section=>section.text).join('\n') : body;
  for (const {url:raw,label} of bodyMapLinks(prose)) {
    const itinerary = parseItinerary(raw);
    if (itinerary) {
      first ??= {place:itinerary.stops[0],itinerary,stopIndex:0};
      if (recent?.id === itinerary.id) {
        const index = itinerary.stops.findIndex(stop=>stopKey(stop)===recent?.stop);
        if (index >= 0) return {place:itinerary.stops[index],itinerary,stopIndex:index};
      }
    } else {
      const place = linkedPlace(raw,label);
      if (!place) continue;
      first ??= {place};
      if (recent?.url === place.url) return {place};
    }
  }
  return first ?? {};
}
