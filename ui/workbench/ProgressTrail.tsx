import {useLayoutEffect,useRef,useState} from 'react';

// A compact progress drawing. Distance along the trail is the fraction of
// completed tasks. No layout or animation loop when the journal is idle.
function Pine({x,y,s=1}:{x:number;y:number;s?:number}){
  return <g transform={'translate('+x+' '+y+') scale('+s+')'} stroke="var(--qd-blue-ink)" strokeWidth="1.35" strokeLinejoin="round">
    <path d="M0 -20L-5 -10L-2 -11L-8 -1Q0 3 8 -1L2 -11L5 -10Z" fill="var(--qd-blue-mist)"/>
    <path d="M0 -8V4m0 -7l3 -3" fill="none" strokeLinecap="round"/>
  </g>;
}
function Alpine({finished}:{finished:boolean}){
  return <>
    <circle cx="77" cy="22" r="15" fill="var(--qd-violet-mist)"/>
    <path d="M10 32q13-2 14-3c2-7 12-9 18-4q3-2 9 1l13 1M150 6l12-1c4-6 11-8 18-2q7-2 11 2l9 1" stroke="var(--qd-blue-mist)" strokeWidth="1.15"/>
    <path fill="var(--qd-blue-line)" d="M0 72L22 60L50 34L63 43L89 20L132 48L165 22L188 29L218 15L262 36V110H0Z"/>
    <path fill="#fffdf2" d="M35 48l15-14 13 9-4 4-8-6-4 5-2-2ZM71 36l18-16 20 13-6 3-10-5-3 4-3-6-8 8ZM149 35l16-13 13 4-2 8-9-5-6 5-1-3Z"/>
    <path d="M0 72L22 60L50 34L63 43L89 20L132 48L165 22L188 29L218 15L262 36M63 43l-8 8M90 31l8 13m-11-6 4 6m-61 7 20-17" stroke="var(--qd-blue)" strokeWidth="1.15"/>
    <path d="M0 75Q34 37 69 53T137 54Q160 32 188 37C217 36 217 19 231 17Q243 15 262 33V110H0Z" stroke="var(--qd-blue-deep)" strokeWidth="1.2" fill="var(--qd-blue-line)"/>
    <path d="M0 94Q72 56 101 66T178 63Q209 40 262 51V110H0Z" fill="var(--qd-blue-line)"/>
    <path d="M0 98Q50 76 80 83C110 93 167 80 181 79C198 77 231 84 262 70V110H0Z" fill="var(--qd-blue-mist)" stroke="var(--qd-blue-light)" strokeWidth="1.1"/>
    <path d="M45 100h18m63-9h6m-56 4h12m94-2h26m-55 9h23m51-17h9M72 90h5m68 4h5" stroke="white" strokeWidth="1.5"/>
    <path d="M0 98q37-18 80-15M186 79q45 4 76-9" stroke="#fffdf2" strokeWidth="2"/>
    <g stroke="var(--qd-blue-ink)" strokeWidth="1.15">
      <path d="M216 64V52l9-8 10 9v12Z" fill="#fffcf3"/>
      <path d="M225 44h12l10 9h-12Z" fill="var(--qd-violet-light)"/>
      <path d="M235 53h11v11l-11 1Z" fill="var(--qd-violet-line)"/>
      <path d="M223 64v-7h4v7m12-7h3v3h-3z" fill="var(--qd-blue-ink)"/>
      <path d="M213 55l12-11 11 10M231 18V-6" strokeWidth="1.7"/>
      <path d="M231-6c6-3 11 4 20 1l-3 5 3 6c-9 4-14-4-20-1Z" fill={finished?'var(--qd-success)':'var(--qd-violet)'}/>
      <path d="M108 13q5-2 7 3 2-5 7-4m-1-4q3-2 4 1 2-3 5-3"/>
      <path d="M96 97h12l-2 3h-8Z" fill="var(--qd-violet-light)"/><path d="M102 96v-9l-6 8h6" fill="white"/>
    </g>
    <Pine x={9} y={56} s={.69}/><Pine x={22} y={51} s={.95}/><Pine x={33} y={57} s={.62}/>
    <Pine x={189} y={60} s={.7}/><Pine x={201} y={60} s={.98}/><Pine x={256} y={56} s={.85}/>
  </>;
}
function Birds({x,y}:{x:number;y:number}){
  return <path transform={'translate('+x+' '+y+')'} d="M0 0q4-2 7 2q2-5 7-4m1-4q3-2 5 1q2-3 5-2" stroke="var(--qd-blue-ink)" strokeWidth="1.15"/>;
}

function Coast(){
  return <>
    <circle cx="133" cy="16" r="16" fill="var(--qd-violet-mist)"/>
    <path d="M12 15h7q7-9 16-2q8-3 13 2h12M169 10h9q6-6 10-2q5-2 11 2h8" stroke="var(--qd-blue-mist)"/>
    <Birds x={72} y={14}/>
    <path d="M0 53L37 32L59 41L94 29L129 47L165 44L187 37L262 43V90H0Z" fill="var(--qd-blue-mist)"/>
    <path d="M0 51L35 47L51 35L78 40L119 55L191 47H262V96H0Z" fill="var(--qd-blue-mist)"/>
    <path d="M0 52H262V110H0Z" fill="var(--qd-blue-mist)"/>
    <path d="M0 52H262M60 60h12m43-5h33m-22 4h11m-16 5h7m-11 37h24m-33 4h10m86-15h8m-35-9h7m53 16h11M69 93h8m-48 7h23" stroke="white" strokeWidth="1.45"/>
    <path fill="var(--qd-violet-line)" stroke="var(--qd-blue-deep)" d="M176 70l10-12l13-3l8-11h22l33-12v46l-23 2l-10-9z"/>
    <path d="M185 58c10-6 14-18 29-17s29-6 48-13v19c-33 3-36 15-77 11Z" fill="var(--qd-blue-mist)" stroke="var(--qd-blue-deep)"/>
    <path d="M204 61l-3 6m16-9l-3 8m27-9l-3 11m7 0l-1 5m7-22l-3 10" stroke="var(--qd-violet-light)"/>
    <g stroke="var(--qd-blue-ink)" strokeWidth="1.2">
      <path d="M213 44l3-26h11l4 26Z" fill="#fffdf2"/>
      <path d="M215 25h13l1 7h-15z" fill="var(--qd-violet-light)" stroke="none"/>
      <path d="M217 17V9h9v8" fill="var(--qd-violet-soft)"/>
      <path d="M214 9l7-7 8 7Z M214 16h15v3h-15Z" fill="var(--qd-violet-light)"/>
      <path d="M221 2v-4m0 46v-7h3v7m-3-16v2m1-17v1" strokeWidth="1.6"/>
      <path d="M233 44v-9l5-5 6 5v9zm5-14h9l6 5h-9zm6 5h9v9h-9z" fill="var(--qd-violet-wash)"/>
      <path d="M238 30h9l6 5h-9z" fill="var(--qd-violet-light)"/>
      <path d="M235 84h-20l6 5h11Z" fill="var(--qd-violet-light)"/>
      <path d="M225 82V65L215 81Zm3 0v-12l7 11Z" fill="white"/>
      <path d="M0 39q21 8 31 22l12 4l-9 7H16L0 80Z" fill="var(--qd-blue-mist)"/>
      <path d="M0 58l25 5 13 11 11 8-37 4L0 83Z" fill="var(--qd-violet-mist)"/>
    </g>
  </>;
}
function Balloon({x,y,scale,color}:{x:number;y:number;scale:number;color:string}){
  return <g transform={'translate('+x+' '+y+') scale('+scale+')'} stroke="#3d3a3c" strokeWidth="1.35">
    <path d="M-5 10l2 8h6l2-8" fill="var(--qd-violet-wash)"/>
    <path d="M-4 16h8l-1 5h-6Z" fill="var(--qd-violet-light)"/>
    <path d="M-5 12C-13 3-19-5-13-15C-8-24 8-24 13-15C19-5 13 3 5 12Z" fill={color}/>
    <path d="M-2 12Q-15-10 0-21Q15-10 2 12Z" fill="var(--qd-violet-wash)"/>
  </g>;
}
function Valley(){
  return <>
    <circle cx="206" cy="17" r="18" fill="var(--qd-violet-line)"/>
    <path d="M0 24h16q5-6 10-4q3-7 18 1l11 3M112 11l8-2q7-9 16 0l15 2M171 26h13q5-9 13-2l14 2" stroke="#acb1b3" strokeWidth="1.2"/>
    <path d="M0 50L45 35L69 44L132 30L143 40L216 22L262 39V110H0Z" fill="var(--qd-violet-line)"/>
    <path d="M0 45C41 32 76 68 132 45S233 37 262 28V110H0Z" fill="var(--qd-violet-mist)" stroke="var(--qd-violet-light)"/>
    <path d="M0 65Q52 38 120 55T262 34V110H0Z" fill="var(--qd-blue-mist)" stroke="var(--qd-blue)"/>
    <path d="M0 71Q65 43 142 64T262 54V110H0Z" fill="var(--qd-violet-line)" stroke="var(--qd-violet)"/>
    <path d="M0 102Q114 41 262 77V110H0Z" fill="var(--qd-blue-mist)" stroke="var(--qd-blue-light)"/>
    <path d="M26 110Q68 78 99 76M65 110Q94 85 109 80M189 70Q219 80 245 110M171 74Q202 94 211 110M163 78Q184 99 182 110M112 110Q121 85 141 78" stroke="var(--qd-violet-soft)" strokeWidth="3"/>
    <path d="M262 98Q201 82 159 97T57 103L0 89V110H262Z" fill="var(--qd-blue-mist)" stroke="var(--qd-blue)"/>
    <Balloon x={65} y={19} scale={1.12} color="var(--qd-violet-light)"/>
    <Balloon x={156} y={23} scale={.62} color="var(--qd-blue-mist)"/>
    <Balloon x={24} y={34} scale={.42} color="var(--qd-violet-mist)"/>
    <Birds x={90} y={28}/>
    {[10,22,127,136,230,252].map((x,i)=><g key={x} transform={'translate('+x+' '+[65,61,57,58,50,44][i]+')'} stroke="var(--qd-blue-deep)" strokeWidth="1.15">
      <path d="M0-22C-4-18-8-2 0-4C6-2 4-16 0-22Z" fill="var(--qd-blue-light)"/><path d="M0-9V0"/>
    </g>)}
    <g stroke="#3d4137" strokeWidth="1.15">
      <path d="M195 49V35l10-7 9 7v14Z" fill="#fffcf1"/>
      <path d="M205 28h11l9 7h-11Zm9 7h11v14h-11Z" fill="var(--qd-violet-line)"/>
      <path d="M205 28h11l9 7h-11Z" fill="var(--qd-violet-light)"/>
      <path d="M201 48v-7h4v7m12-10h4v4h-4zm-12-15v-6l4 2-4 2"/>
    </g>
  </>;
}

function City(){
  return <>
    <circle cx="162" cy="17" r="16" fill="var(--qd-violet-mist)"/>
    <path d="M6 16h9q4-6 10-3q6-9 13 2l13 1M92 12h10q4-6 9-3q5-7 12 2l9 1" stroke="#a5a6ac" strokeWidth="1.1"/>
    <Birds x={113} y={26}/>
    <path d="M0 68V34h21V23h11v17h17v-9H65v14h31V26h14v11h8v10h15V32h9v-5h10v19h17V31h18V20h18v25h13V23h19v14h12V25h13V77Z" fill="var(--qd-blue-line)"/>
    <g stroke="var(--qd-blue-deep)" strokeWidth="1.15">
      <path d="M0 71V44h12V30h18v22h21V24h12v24h12V35h15v22h20V44h13v19h35v-8h9V43h12V27h13v33h29V38h23v17h7V40h11V75Z" fill="var(--qd-blue-mist)"/>
      <path d="M210 3v9m-3 4h6l6 44h-18Z" fill="var(--qd-violet-soft)"/>
      <path d="M204 14l6-3 6 3v3h-12zm2 10h8l1 6h-10zm-2 14h12l1 5h-14Z" fill="var(--qd-violet-mist)"/>
      <path d="M17 34v10m6-10v10m33-14v12m4-12v12m19-1h6m-6 6h6m-6 6h6m99-20v18m4-18v18m39-7v10m8-10v10" stroke="var(--qd-violet-wash)" strokeWidth="1.7"/>
      <path d="M0 55q25-9 46 0q29-6 39 6q13-7 28 1q28-6 50-1q64-14 99-3v22H0Z" fill="var(--qd-blue-mist)"/>
      <path d="M0 70h262v42H0Z" fill="var(--qd-blue-mist)" stroke="var(--qd-blue-light)"/>
      <path d="M0 77h31m69 5h44m-25-4h37m-13 12h26m17 7h19m-48 9h17m31-2h33m-54-20h9M51 92h40m-63 11h15m-27-7h9" stroke="white" strokeWidth="1.45"/>
      <path d="M0 54Q24 50 43 23Q81 64 130 50Q145 48 157 33Q193 64 236 61" stroke="var(--qd-blue)"/>
      <path d="M41 20h5v52h-5zm114 9h4v43h-4Z" fill="var(--qd-violet-light)"/>
      <path d="M14 51v12m11-18v18m10-27v27m18-30v30m9-22v22m8-18v18m10-14v14m13-10v10m10-10v10m11-10v10m10-12v12m10-14v14m9-19v19m22-24v24m10-18v18m13-12v12m12-8v8"/>
      <path d="M0 62h262v5H0Z" fill="var(--qd-violet-wash)"/>
      <path d="M173 89h27l7-6h-40Zm1-6v-7h19l7 7Z" fill="#fffcf0"/>
      <path d="M168 84h38l-6 5h-27Z" fill="var(--qd-violet-light)"/>
      <path d="M179 79h3m4 0h5m-10-3v-4"/>
      <path d="M0 88l26 1 6 11 29 2 6 8H0Zm262-2l-21 3-7 9-12 12h40Z" fill="var(--qd-blue-mist)"/>
    </g>
  </>;
}

const scenes=[
  {name:'alpine',Art:Alpine,path:'M21 88C12 60 62 68 90 73S164 85 153 63C144 46 113 60 117 42S173 33 187 35S226 32 231 17'},
  {name:'coast',Art:Coast,path:'M17 77C47 82 48 96 91 84S133 68 152 80S177 94 188 77S202 49 221 47'},
  {name:'valley',Art:Valley,path:'M11 87Q38 62 76 70T116 85C115 101 57 99 58 85S147 78 169 69S175 55 205 52'},
  {name:'city',Art:City,path:'M21 94C44 89 54 75 82 78S95 101 127 98S144 76 173 73S209 70 239 58'}
];
let lastScene=-1;
function chooseScene(){
  const remaining=scenes.length-(lastScene<0?0:1);
  const choice=Math.floor(Math.random()*remaining);
  return lastScene>=0 && choice>=lastScene?choice+1:choice;
}
export function ProgressTrail({done,total,projectId}:{done:number;total:number;projectId?:string}){
  // The progress editor varies per visit. Directory illustrations remain stable.
  const [scene]=useState(()=>{
    if(!projectId)return chooseScene();
    let hash=0;
    for(const ch of projectId)hash=(hash*31+ch.charCodeAt(0))>>>0;
    return hash%scenes.length;
  });
  useLayoutEffect(()=>{if(!projectId)lastScene=scene;},[scene,projectId]);
  const {name,Art,path}=scenes[scene];
  const ref=useRef<SVGPathElement>(null);
  const fraction=total?Math.min(done/total,1):0;
  const [spot,setSpot]=useState({x:21,y:88});
  useLayoutEffect(()=>{
    const line=ref.current;
    if(!line)return;
    const {x,y}=line.getPointAtLength(line.getTotalLength()*fraction);
    setSpot({x,y});
  },[fraction]);
  return <svg data-scene={name} className="q-progress-trail" viewBox="0 -9 262 119" aria-hidden="true" fill="none" strokeLinecap="round" strokeLinejoin="round">
    <Art finished={!!total&&done===total}/>
    <path d={path} stroke="#fdf9ee" strokeWidth="6"/>
    <path d={path} stroke="var(--qd-blue)" strokeWidth="1.55" strokeDasharray="3 4"/>
    <path d={path} ref={ref} stroke="#1c2724" strokeWidth="3" pathLength="1" strokeDasharray={fraction+' 1'}/>
    <circle cx={spot.x} cy={spot.y+1} r="7" fill="var(--qd-blue-ink)" opacity=".14"/>
    <circle cx={spot.x} cy={spot.y} r="6" stroke="var(--qd-blue-ink)" fill="#fff" strokeWidth="1.6"/>
    <circle cx={spot.x} cy={spot.y} r="3.3" fill={fraction===1?'var(--qd-success)':'var(--qd-violet-light)'}/>
  </svg>;
}
