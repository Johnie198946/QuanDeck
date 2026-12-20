import type {ReactNode} from 'react';
import {Icon} from '../../src/components/ui/Icon';
import {AirlineLogos} from './AirlineLogo';
import type {FlightSegment} from '../../src/integration/desktop';

type OptionRowProps = {
  carriers:Pick<FlightSegment,'airline'|'number'|'airlineLogo'>[]; offeredLogo?:string;
  date:string; bound:string; times:string; dayOffset?:number; carrier:string; duration:string; route:string;
  returning?:{times:string;dayOffset?:number;duration:string;stops:string;carrier:string;route:string;carriers:FlightSegment[]};
  stops:string; via?:string; price?:string; priceBasis?:string; tag?:string; actions?:ReactNode; children:ReactNode;
};
export function FlightOptionRow(p:OptionRowProps) {
  const logos=<AirlineLogos segments={p.carriers} offered={p.offeredLogo}/>;
  const back=p.returning;
  return <article className="qd-flight-row">
    {p.tag&&<small className="qfc-tag" data-cheap={p.tag==='最低价'||undefined}>{p.tag}</small>}
    <details><summary className={back?'qfc-pair':undefined}>
      {back?<span className="qfc-bounds">{[p,back].map((leg,i)=><span key={i}>
        <small>{i?'回':'去'}</small>
        <span><strong>{leg.times}{!!leg.dayOffset&&<sup>{leg.dayOffset>0?'+':''}{leg.dayOffset}</sup>}</strong>
          <small>{leg.route} · {leg.stops}</small></span>
        <span><strong>{leg.duration}</strong><small className="qfc-bound-carrier">
          <AirlineLogos segments={leg.carriers}/>{leg.carrier}
        </small></span>
      </span>)}</span>:<>
      <span className="qd-flight-carrier">{logos}<span><strong>{p.date}</strong><small>{p.bound}</small></span></span>
      <span className="qd-flight-time"><strong>{p.times}{!!p.dayOffset&&<sup>{p.dayOffset>0?'+':''}{p.dayOffset}</sup>}</strong>
        <small><span className="qfc-mobile-logo">{logos}</span>{p.carrier}</small></span>
      <span className="qd-flight-duration"><strong>{p.duration}</strong><small>{p.route}</small></span>
      <span className="qd-flight-stops"><strong>{p.stops}</strong><small>{p.via}</small></span>
      </>}
      {p.price&&<span className="qfc-offer-price" data-cheap={p.tag==='最低价'||undefined}><strong>{p.price}</strong><small>{p.priceBasis}</small></span>}
      <Icon className="qd-flight-chevron" name="chevron-down" size={15}/>
    </summary>{p.children}</details>
    {p.actions}
  </article>;
}
