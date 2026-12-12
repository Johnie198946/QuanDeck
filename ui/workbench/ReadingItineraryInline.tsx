import { itineraryLabel, itineraryLink, parseItinerary, type SavedItinerary } from '../../src/data/maps/readingPlace';

function appendGlyph(button: HTMLButtonElement) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width','13'); svg.setAttribute('height','13');
  svg.setAttribute('viewBox','0 0 24 24'); svg.setAttribute('fill','none'); svg.setAttribute('stroke','currentColor');
  svg.setAttribute('stroke-width','1.7'); svg.setAttribute('stroke-linecap','round'); svg.setAttribute('stroke-linejoin','round');
  svg.setAttribute('aria-hidden','true');
  const path = document.createElementNS(svg.namespaceURI,'path');
  path.setAttribute('d', 'M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0z M14 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0');
  svg.append(path); button.append(svg);
}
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
    appendGlyph(button);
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
