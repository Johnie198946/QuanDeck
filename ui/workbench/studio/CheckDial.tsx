import type {CSSProperties} from 'react';
import {Icon,type IconName} from '../../../src/components/ui/Icon';
import type {hoursChange} from '../../../src/data/projections/placeCheck';

type Shift=ReturnType<typeof hoursChange>;

// The hands are based on the changed opening (or closing) time, never on the
// device clock. A compass fills the same space while we wait for evidence.
function Hands({from,to}:NonNullable<Shift>){
  const hand=(which:'hour'|'minute',start:number,end:number)=>
    <path className={'qds-dial-'+which} d={which==='hour'?'M0 1V-12':'M0 3V-17'}
      style={{'--start':start+'deg','--end':end+'deg'} as CSSProperties}/>;
  const delta=to-from;
  // Keep the direction, but avoid spinning the minute hand many times.
  const minutes=Math.abs(delta)>90?(delta%60||Math.sign(delta)*60):delta;
  return <g strokeLinecap="round">
    <path d="M0 0V-12" stroke="currentColor" strokeDasharray="1 3" strokeWidth="2" opacity=".55" transform={'rotate('+from/2+')'}/>
    {hand('hour',from/2,to/2)}
    {hand('minute',from%60*6,(from%60+minutes)*6)}
    <circle r="2.5" fill="currentColor"/>
    <circle r=".9" fill="var(--qr-surface)"/>
  </g>;
}

export function CheckDial({shift,waiting,icon='map-pin'}:{shift?:Shift;waiting?:boolean;icon?:IconName}){
  return <svg className="qds-dial" aria-hidden="true" viewBox="0 0 104 80" fill="none">
    <g className="qds-dial-trail" stroke="currentColor" strokeLinecap="round">
      <path d="M2 44C15 44 18 40 13 37C7 33 5 45 21 51S67 57 83 34L94 19" strokeDasharray="2 4" strokeWidth="1.5"/>
      <path d="M8 23h6m-3-3v6M86 48h6m-3-3v6" strokeWidth="1.4"/>
      <circle cx="82" cy="63" r="1.5"/>
      <g className="qds-dial-plane">
        <path d="M88 14l14-7-6 15-2-6Z" strokeLinejoin="round" fill="var(--qr-surface)" strokeWidth="1.5"/>
        <path d="m94 16 7-8"/>
      </g>
    </g>
    <g transform="translate(51 40)">
      <g className="qds-dial-case">
        <circle cy="1.5" r="31" fill="currentColor" opacity=".18"/>
        <circle r="31" fill="var(--qr-surface)" stroke="currentColor" strokeWidth="1.6"/>
        <circle r="28" fill="var(--dial-paper)"/>
        {shift&&<circle r="27" stroke="currentColor" opacity=".6" strokeWidth="4"
          pathLength="720" strokeDasharray={Math.abs(shift.to-shift.from)+' 720'}
          transform={'rotate('+(Math.min(shift.from,shift.to)/2-90)+')'}/>}
        <circle r="24" stroke="currentColor" strokeOpacity=".58" strokeWidth="2" strokeDasharray="1 3.1888"/>
        {Array.from({length:12},(_,i)=><path key={i} d={i%3?'M0-25v2':'M0-25v4'} transform={'rotate('+i*30+')'}
          stroke="currentColor" strokeWidth={i%3?1.2:2.4} strokeLinecap="round"/>)}
      </g>
      {waiting?<g className="qds-dial-compass">
        <path d="M-4 0 0-19 4 0Z" fill="currentColor"/>
        <path d="M-4 0 0 19 4 0Z" fill="var(--qr-copy)"/>
        <circle r="2.6" fill="var(--qr-surface)" stroke="currentColor"/>
      </g>:shift?<Hands {...shift}/>:<g transform="translate(-14 -14)">
        <g className="qds-dial-mark"><Icon name={icon} size={28}/></g>
      </g>}
    </g>
  </svg>;
}
