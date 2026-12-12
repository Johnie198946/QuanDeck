import { createContext, useContext } from 'react';
import type { Components } from 'react-markdown';
import type { GoogleNotePoint } from '../../data/noteMap';

export interface ItineraryPlaces {
  stops: readonly GoogleNotePoint[];
  onLocate: (point: GoogleNotePoint) => void;
}
export const ItineraryPlaceContext = createContext<ItineraryPlaces | undefined>(undefined);

interface MarkdownNode {
  type: string;
  tagName?: string;
  value?: string;
  children?: MarkdownNode[];
  properties?: Record<string, unknown>;
}

// Only the itinerary reader supplies this plugin. Leave source links, code and media intact.
export function itineraryPlaceMentions(stops: readonly GoogleNotePoint[]) {
  const names = new Map<string, number>();
  stops.forEach((stop, index) => {
    const label = stop.label.trim();
    const shortName = label.split(/[,，]/u)[0].trim();
    const terms = [label, shortName];
    // Bilingual names can also appear as just the Chinese or Latin name in the prose.
    const bilingual = /^([\p{Script=Latin}][\p{Script=Latin} .'’–-]*?)\s+([\p{Script=Han}]{2,})$|^([\p{Script=Han}]{2,})\s+([\p{Script=Latin}][\p{Script=Latin} .'’–-]*)$/u.exec(shortName);
    if (bilingual) terms.push(...bilingual.slice(1).filter(Boolean));
    for (const term of new Set(terms)) {
      if (term.length < 2) continue;
      const key = term.toLowerCase();
      const previous = names.get(key);
      // An ambiguous short name must never activate a different stop.
      names.set(key, previous === undefined || previous === index ? index : -1);
    }
  });
  const terms = [...names].filter(([, index]) => index >= 0).map(([term]) => term).sort((a, b) => b.length - a.length);
  const escape = (term: string) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = terms.length ? new RegExp(terms.map(term => {
    const left = /^[\p{Script=Latin}\d]/u.test(term) ? '(?<![\\p{Script=Latin}\\d])' : '';
    const right = /[\p{Script=Latin}\d]$/u.test(term) ? '(?![\\p{Script=Latin}\\d])' : '';
    return left + escape(term) + right;
  }).join('|'), 'giu') : undefined;

  function visit(parent: MarkdownNode) {
    if (!pattern || !parent.children || ['a', 'button', 'code', 'pre', 'img'].includes(parent.tagName ?? '')) return;
    parent.children = parent.children.flatMap((node): MarkdownNode[] => {
      if (node.type !== 'text' || !node.value) {
        visit(node);
        return [node];
      }
      const parts: MarkdownNode[] = [];
      let end = 0;
      for (const match of node.value.matchAll(pattern)) {
        if (match.index > end) parts.push({type:'text', value:node.value.slice(end, match.index)});
        parts.push({type:'element', tagName:'button', properties:{'data-itinerary-stop':names.get(match[0].toLowerCase())},
          children:[{type:'text', value:match[0]}]});
        end = match.index + match[0].length;
      }
      if (!parts.length) return [node];
      if (end < node.value.length) parts.push({type:'text', value:node.value.slice(end)});
      return parts;
    });
  }
  return () => visit;
}

export const ItineraryMention: NonNullable<Components['button']> = ({children, node}) => {
  const places = useContext(ItineraryPlaceContext);
  const index = Number(node?.properties['data-itinerary-stop']);
  const point = places?.stops[index];
  return places && point ? <button type="button" className="qsg-place-mention" title={'在地图上定位：' + point.label}
    onClick={() => places.onLocate(point)}>{children}</button> : <>{children}</>;
};
