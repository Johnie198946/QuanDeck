import {AirlineLogos} from './AirlineLogo';
import type {SavedBound} from './flightItinerary';

const stamp = (value: string) => value.slice(0, 10) + ' ' + value.slice(11, 16);

export function FlightSegments({segments}: Pick<SavedBound, 'segments'>) {
  return <ol className="qd-flight-segments">{segments.map((leg, i) => <li key={i}>
    <strong>{leg.from} → {leg.to}</strong>
    <span>{stamp(leg.departure)} → {stamp(leg.arrival)}</span>
    <small className="qfc-segment-airline"><AirlineLogos segments={[leg]}/>{[leg.airline, leg.number].filter(Boolean).join(' · ')} · 机场当地时间</small>
  </li>)}</ol>;
}
