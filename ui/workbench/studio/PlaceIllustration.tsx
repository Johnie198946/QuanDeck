import {venueCategory} from '../../../src/data/tripBookings';
import type {StudioPlace} from '../../../src/data/travelStudio';
import {TravelSketch,sketchKind} from './TravelSketch';

// Local vector art only. It is deliberately outside the photo, album and
// export data models and does not make a claim about a particular venue.
const palettes=[
  ['var(--qd-blue-line)','white','var(--qd-violet-light)','var(--qd-blue-mist)','var(--qd-blue)','var(--qd-blue-ink)'],
  ['var(--qd-violet-line)','white','var(--qd-blue-light)','var(--qd-violet-mist)','var(--qd-violet)','var(--qd-violet-ink)'],
  ['var(--qd-blue-soft)','white','var(--qd-violet)','var(--qd-violet-mist)','var(--qd-blue-light)','var(--qd-blue-ink)'],
];

export function PlaceIllustration({place,id}:{place:Pick<StudioPlace,'name'|'kind'|'key'> & {profile?:{id:string};sources?:StudioPlace['sources']};id?:string}){
  const seed=Array.from(place.name||place.key).reduce((n,c)=>(n*31+c.codePointAt(0)!)>>>0,0);
  const sketch=sketchKind(place.kind,place.name);
  const slot=(id||place.profile?.id)?.match(/^p(\d{1,3})$/);
  const variant=(slot?Number(slot[1])+2:seed)%palettes.length;
  const [sky,light,accent,haze,ridge,ink]=palettes[variant];
  const category=venueCategory(place.kind,place.name)||
    (/车站|铁路|交通|机场|码头|地铁|駅|station|airport|transit|terminal/i.test(place.kind||place.name)?'transit':'sight');
  return <span className="qds-illustration" role="img" aria-label={place.name+' · 示意图'}>
    <svg viewBox="0 0 320 210" preserveAspectRatio="xMidYMid slice" aria-hidden="true" data-scene={category}>
      {sketch?<TravelSketch scene={sketch} name={place.name} source={place.sources?.[0]?.[2]}/>:<>
      <rect width="320" height="210" fill={sky}/>
      <g transform={seed%2?'translate(320 0) scale(-1 1)':undefined}>
        <circle cx="221" cy="65" r="31" fill={light}/>
        <path fill={light} opacity=".65" d="M34 54q9-9 26-6q13-18 32-5q17-1 31 11Zm173 22h81q-7-7-20-6q-9-12-21-4q-11-1-15 5Z"/>
        <path fill={haze} d="M0 82Q55 48 110 94T222 98T320 67V171H0Z"/>
        <path fill={ridge} d="M0 122Q48 64 139 111T320 86V155H0Z"/>
        <path fill={haze} d="M0 133H320V210H0Z"/>
        <path stroke={light} strokeWidth="3" strokeLinecap="round" opacity=".76" d="M191 142h49m-30 9h48m-59 9h24m-42 12h55m-101 9h36m73-50h32M75 163h48"/>
        {category==='stay'&&variant===1?<>
          <path fill={light} d="M0 165h320v45H0Z"/>
          <path fill={accent} d="M0 174h320v6H0Z"/>
          <path stroke={ink} strokeWidth="5" d="M130 45v126"/>
          <path fill={light} d="M47 88q28-31 83-44 54 13 83 44Z"/>
          <path fill={accent} d="M47 88q28-31 83-44-33 15-45 44Zm66 0 17-44 17 44Zm62 0q-8-24-45-44 54 13 83 44Z"/>
          <path fill={ink} d="M62 125h10l23 23h105l-5 8H90Zm18 40 9-15 6 3-8 12Zm90-13h8l8 13h-8Z"/>
          <path fill={light} d="M68 118h39l22 22h89l-17 8H94Z"/>
          <path stroke={light} fill="none" strokeWidth="4" d="M212 174v-32a7 7 0 0 1 14 0v7m5 25v-32a7 7 0 0 1 14 0v7m-33 6h19m-19 9h19"/>
        </>:category==='stay'&&variant===2?<>
          <path fill={ink} fillRule="evenodd" d="M0 0H320V210H0ZM61 175V108a99 94 0 0 1 198 0v67Z"/>
          <path fill={accent} d="M0 0h128C77 45 94 90 56 111l29 74H0Zm320 0H192c51 45 34 90 72 111l-29 74h85Z"/>
          <path stroke={light} strokeWidth="4" d="M4 109h54m204 0h54M45 133h230M45 170h230"/>
          {Array.from({length:11},(_,i)=><path key={i} stroke={light} strokeWidth="3" d={'M'+(65+i*19)+' 135v34'}/>)}
          <ellipse fill={ink} cx="159" cy="170" rx="72" ry="12"/>
          <path fill={light} d="M88 168h142l33 42H54Z"/>
          <path fill={accent} d="M123 145h29v9q0 13-14 13t-15-13Z"/>
          <circle cx="153" cy="153" r="6" stroke={accent} strokeWidth="3" fill="none"/>
          <path fill={ridge} d="M178 150h13l5 17h-23Zm4 1q-16-7-15-23 15 3 15 23m2 0q2-23 19-25-3 19-19 25"/>
        </>:category==='stay'?<>
          <path fill={ink} d="M20 134V87h64V47h90v36h29v51Z"/>
          <path fill={light} d="M64 132V52h87v31h35v49Z"/>
          <path fill={accent} d="M55 54l24-16h48l32 16Zm91 31 7-12h26l16 12Z"/>
          {[0,1,2,3].map(col=><path key={col} transform={'translate('+(72+col*19)+' 0)'} fill={ridge}
            d="M0 76V64a6 6 0 0 1 12 0v12Zm0 25V89a6 6 0 0 1 12 0v12Zm0 30v-16a6 6 0 0 1 12 0v16Z"/>)}
          <path fill={accent} d="M60 76h94v4H60Zm0 25h129v4H60Zm-26 29h169v5H34Z"/>
          <path fill={ink} d="M161 129V96a6 6 0 0 1 12 0v33ZM53 138h128l-58 6H72Z"/>
          <path fill={light} d="M220 157l18-30v30Z"/><path fill={ink} d="M213 160h40l-7 5h-26Z"/>
        </>:category==='food'?<>
          <path fill={accent} d="M0 113H320V210H0Z"/>
          <path fill={light} d="M60 113h104l66 97H100Z" opacity=".55"/>
          <ellipse fill={ink} opacity=".2" cx="144" cy="164" rx="82" ry="15"/>
          <path fill={light} d="M57 115a83 60 0 0 0 166 0Z"/>
          <ellipse fill={light} cx="140" cy="115" rx="83" ry="28"/>
          <ellipse fill={accent} cx="140" cy="116" rx="71" ry="20"/>
          <path stroke={light} strokeWidth="5" fill="none" d="M98 114q21-24 46 0t43 2m-91 8q21-24 46 0t43 2"/>
          <path fill={ridge} d="M125 119q-35-3-34-31q33-1 34 31q-2-20 24-30q-2 25-24 30"/>
          <ellipse cx="171" cy="108" rx="19" ry="13" fill={light}/><circle cx="172" cy="107" r="8" fill="#e3a245"/>
          <path stroke={ink} strokeWidth="4" strokeLinecap="round" d="M164 120l88-70m-79 77 90-66"/>
          <path stroke={light} strokeWidth="3" fill="none" strokeLinecap="round" d="M121 78q12-10 0-19t1-19m19 41q11-9 1-19t2-17"/>
        </>:category==='transit'?<>
          <path fill={ink} d="M0 125h320v10H0Zm52 8h18v40H52Zm110 0h18v40h-18Zm110 0h18v40h-18Z"/>
          <path fill={light} d="M0 76h186q21 0 47 21l22 17q6 10-14 10H0Z"/>
          <path fill={accent} d="M0 109h250l6 6H0Z"/>
          <path fill={ink} d="M184 83h26l25 19h-34Z"/>
          {[0,1,2,3,4].map(n=><rect key={n} x={n*35} y="84" width="26" height="18" rx="4" fill={ridge}/>)}
        </>:<>
          <path fill={ink} d="M0 137q47-14 75-7l53-17 45 18 44 5q-137 20-217 4Z"/>
          <path fill={light} d="M78 131V85h86v46Z"/>
          <path fill={accent} d="M68 85 121 53l53 32ZM84 57l37-26 37 26Z"/>
          <path fill={ink} d="M68 85h106v5H68Zm16-28h74v4H84Zm36-26v-9h2v9ZM81 130v-34h9v34Zm28 0v-19a12 12 0 0 1 24 0v19Zm43 0v-34h9v34Z"/>
          <path stroke={ink} strokeWidth="2" fill="none" d="M189 51q7-2 11 5 3-7 11-5m32-14q6-3 10 3 3-6 10-4"/>
        </>}
        <path fill={ink} d="M0 210V96q33 12 33 63q12-18 37-19q-3 27-25 35q49-4 79 35Zm320 0V81q-31 10-29 61q-13-26-40-29q1 34 29 48q-45-3-70 49Z"/>
        <path fill={ridge} d="M5 210q3-36 40-49q-4 24-25 36q34-12 52 13Zm315 0v-55q-27 7-28 41q-12-23-42-18q10 21 29 32Z"/>
      </g></>}
    </svg>
    <span aria-hidden="true">示意图</span>
  </span>;
}
