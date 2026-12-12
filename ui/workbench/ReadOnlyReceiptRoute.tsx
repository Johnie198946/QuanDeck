import {useMemo, useState} from 'react';
import type {KnowledgeNote} from '../../src/data/knowledgeNotes';
import {hashText} from '../../src/data/contentHash';
import {atlasNoteMap, type AtlasRouteInput} from '../../src/data/maps/confirmedRoute';
import {groundReceiptStops} from '../../src/data/maps/receiptRoutePlaces';
import {ConfirmedRouteCard} from './ConfirmedRouteCard';
import {GoogleNoteMap} from './map/GoogleNoteMap';
import {preferredReadingLocation} from './map/noteLocationSession';

export function ReadOnlyReceiptRoute({route, note}: {route:AtlasRouteInput; note?:KnowledgeNote}) {
  const [selected, setSelected] = useState(0);
  const region = useMemo(() => note && preferredReadingLocation(note.id,note.body).place?.label, [note?.id,note?.body]);
  const input = useMemo(() => ({...route, stops:groundReceiptStops(route.stops,region)}), [route,region]);
  const map = useMemo(() => atlasNoteMap(input), [input]);
  const saved = note?.routeCards?.['receipt-route-v2-'+hashText(JSON.stringify(input))];
  if (saved) return <ConfirmedRouteCard route={saved.route} artwork={saved.artwork}/>;
  return <section className="qps-result-route" aria-label={route.title}>
    <strong>{route.title}</strong><GoogleNoteMap route={map} selected={selected} onSelect={setSelected}/>
    <small>{input.stops.map(stop => stop.label).join(' → ')}</small>
  </section>;
}
