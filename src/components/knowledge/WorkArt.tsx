import type {Drawing} from '../../data/workNote';

/** Only pre-validated numeric path data and opaque colours, never raw Agent markup. */
export function WorkArt({art,name}:{art:Drawing;name:string}){
 return <svg viewBox="0 0 640 360" role="img" aria-label={name} width="100%" style={{display:'block',borderRadius:10}}>
  <rect width={640} height={360} fill={art.background}/>
  {art.paths.map(([d,fill,stroke,width],i)=><path d={d} key={i} fill={fill} stroke={stroke} strokeWidth={width} strokeLinejoin="round" strokeLinecap="round"/>)}
 </svg>
}
