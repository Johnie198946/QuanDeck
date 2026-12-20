import type {Drawing} from '../../data/workNote';

/** Only validated paths, colours and plain-text labels, never raw Agent markup. */
export function WorkArt({art,name}:{art:Drawing;name:string}){
 return <svg viewBox={art.labels?.length?"0 0 640 410":"0 0 640 360"} role="img" aria-label={name} width="100%" style={{display:'block',borderRadius:10}}>
  <rect width={640} height={360} fill={art.background}/>
  {art.paths.map(([d,fill,stroke,width],i)=><path d={d} key={i} fill={fill} stroke={stroke} strokeWidth={width} strokeLinejoin="round" strokeLinecap="round"/>)}
  {!!art.labels?.length&&<><rect y="360" width="640" height="50" fill="#faf9f6"/>
    {art.labels.map((t,i,a)=><text key={i} x={(i+.5)*640/a.length} y={391} fill="#243747" fontSize={a.length===4?16:18} fontWeight={600} textAnchor="middle">{t}</text>)}</>}
 </svg>
}
