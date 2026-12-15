import type {ReactNode} from 'react';
import {Icon} from '../../src/components/ui/Icon';
import {AirlineLogos} from './AirlineLogo';
import {FlightSegments} from './FlightSegments';
import {airportNames, durationText, type SavedBound} from './flightItinerary';
import {AtlasModeIcon} from './routeAtlasModes';
import './saved-flight-ticket.css';

const calendarDate = new Intl.DateTimeFormat('zh-CN', {month:'long', day:'numeric', weekday:'short', timeZone:'UTC'});

function Endpoint({code, city, value, days = 0}: {code:string; city?:string; value:string; days?:number}) {
  const label = city && city !== code ? city : airportNames[code];
  return <div className="qft-endpoint">
    <time dateTime={value}>{value.slice(11, 16)}{Number.isFinite(days) && days !== 0 &&
      <sup aria-label={days > 0 ? '晚 '+days+' 天抵达' : '早 '+Math.abs(days)+' 天抵达'}>{days > 0 ? '+' : ''}{days}</sup>}
    </time>
    <div className="qft-airport"><b>{code}</b>{label && <span>{label}</span>}</div>
  </div>;
}

type Props = {
  outbound:SavedBound; returning?:SavedBound; direction?:string; legacy?:boolean; fromCity?:string; toCity?:string;
  onEdit?:()=>void; demo?:boolean; legFares?:string[]; uncertainStops?:boolean; children?:ReactNode;
};

function SavedDirection({bound, label, legacy, fromCity, toCity, onEdit, legFare}: {
  bound:SavedBound; legFare?:string; label:string; legacy?:boolean; fromCity?:string; toCity?:string; onEdit?:()=>void;
}) {
  const {segments, minutes} = bound;
  const first = segments[0];
  const last = segments[segments.length - 1];
  const departureDay = Date.parse(first.departure.slice(0, 10));
  const arrivalDay = Date.parse(last.arrival.slice(0, 10));
  const days = (arrivalDay - departureDay) / 86_400_000;
  const carriers = [...new Set(segments.map(s => s.airline).filter(Boolean))].join(' / ');
  const number = segments.length === 1 ? first.number : '';
  const changes = segments.length - 1;
  const stops = changes ? changes + ' 次中转' : legacy ? '经停待核对' : '直飞';
  const overnight = segments.slice(1).some((s, i) => s.departure.slice(0,10) > segments[i].arrival.slice(0,10));
  return <div className="qft-bound">
    <div className="qft-brand">
      <AirlineLogos segments={segments} offered={bound.airlineLogo}/>
      <div className="qft-identity">
        <div className="qft-carrier"><strong>{carriers || number || '航班行程'}</strong>{carriers && number && <span>{number}</span>}</div>
        <div className="qft-date">{label}<i aria-hidden="true"/> <time dateTime={first.departure.slice(0,10)}>{Number.isFinite(departureDay) ? calendarDate.format(departureDay) : first.departure.slice(0,10)}</time></div>
      </div>
      {legFare && <strong className="qft-leg-fare">{legFare}</strong>}
      {onEdit && <button type="button" className="qft-edit" aria-label="编辑航班" title="编辑航班" onClick={onEdit}><Icon name="pencil" size={15}/></button>}
    </div>
    <div className="qft-route">
      <Endpoint code={first.from} city={fromCity} value={first.departure}/>
      <div className="qft-crossing">
        <span className="qft-path" aria-hidden="true"><i/><AtlasModeIcon mode="flight" size={17}/><i/></span>
        <span className="qft-status">{[typeof minutes === 'number' && Number.isFinite(minutes) ? durationText(minutes) : '', stops, overnight ? '过夜转机' : ''].filter(Boolean).join(' · ')}</span>
      </div>
      <Endpoint code={last.to} city={toCity} value={last.arrival} days={days}/>
    </div>
    <details className="qft-details">
      <summary><span>机场当地时间</span><b>航段详情 <Icon name="chevron-down" size={14}/></b></summary>
      <FlightSegments segments={segments}/>
    </details>
  </div>;
}

export function SavedFlightTicket({outbound, returning, direction, legacy, legFares, uncertainStops, fromCity, toCity, onEdit, demo, children}: Props) {
  return <section className="qfc-ticket qfc-confirmed" aria-label="航班行程">
    {demo && <div className="qd-flight-notice">示例航班 · 演示数据</div>}
    <SavedDirection bound={outbound} label={returning?'去程':direction==='返程'?'返程':direction==='去程'?'去程':'单程'} legFare={legFares?.[0]} legacy={legacy||uncertainStops} fromCity={fromCity} toCity={toCity} onEdit={onEdit}/>
    {returning && <SavedDirection bound={returning} label="回程" legFare={legFares?.[1]} legacy={uncertainStops}/>}
    {children}
  </section>;
}
