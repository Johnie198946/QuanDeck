import { itineraryLabel, itineraryLink, parseItinerary, type SavedItinerary } from '../../src/data/maps/readingPlace';

import {travelIcons} from '../../src/data/maps/transportShapes';
import {placeIcon} from '../../src/data/maps/placeSymbol';

export function itineraryNode(href: string, route: SavedItinerary) {
  const group = document.createElement('span');
  group.className = 'qr-itinerary-inline'; group.contentEditable = 'false';
  group.dataset.readingItinerary = href; group.dataset.itineraryId = route.id;
  group.dataset.label = itineraryLabel(route);
  group.setAttribute('role','group'); group.setAttribute('aria-label','笔记地点');
  route.stops.forEach((stop, index) => {
    if (index) {
      const separator = document.createElement('span');
      separator.className = 'qr-itinerary-separator'; separator.setAttribute('aria-hidden','true');
      separator.textContent = route.roadTrip ? '→' : '·'; group.append(separator);
    }
    const button = document.createElement('button');
    button.type = 'button'; button.dataset.readingStop = String(index);
    button.setAttribute('aria-label','查看地点攻略 · ' + stop.label);
    button.append(travelIcons.place(placeIcon(stop.locationType,stop.label),13));
    const label=document.createElement('span'); label.textContent=stop.label; button.append(label); group.append(button);
  });
  if (route.stops.length>1) {
    const target=document.createElement('span');
    target.dataset.noteTimetable=href;
    group.append(target);
  }
  return group;
}

export function ReadingItineraryInline({href, route}: {href: string; route: SavedItinerary}) {
  // NoteWriter clones its hidden Markdown source. Generate the same escaped DOM
  // as a native editor insertion, including a separate button for each stop.
  const node = itineraryNode(href, route);
  return <span className={node.className} contentEditable={false} data-reading-itinerary={href} data-itinerary-id={route.id}
    data-label={node.dataset.label} role="group" aria-label="笔记地点" dangerouslySetInnerHTML={{__html:node.innerHTML}}/>;
}

export function itineraryMarkdown(node: HTMLElement) {
  const href = node.dataset.readingItinerary, route = href && parseItinerary(href);
  if (!href || !route) return '';
  return itineraryLink(route,href);
}
