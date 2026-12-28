import {travelMapSections,type MapUrlPoint,type TravelMode} from '../../src/data/travelRoute';
import {Icon} from '../../src/components/ui/Icon';
import './route-navigation.css';

export function RouteNavigation({stops,mode,navigationUrl,label='Google 地图导航',className='qdr-navigation'}:{
  stops:readonly MapUrlPoint[];mode:TravelMode;navigationUrl?:string;label?:string;className?:string;
}) {
  const sections=travelMapSections(stops,mode,typeof navigator!=='undefined'&&/Android|Mobile|iPhone|iPad/.test(navigator.userAgent));
  if(!sections.length)return null;
  const icon=<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="m21.2 2.8-7.5 18.4-3.4-7.5-7.5-3.4z"/></svg>;
  if(sections.length===1&&sections[0].url){
    const href=navigationUrl&&navigationUrl.length<=2048?navigationUrl:sections[0].url;
    return <a className={className} href={href} target="_blank" rel="noopener noreferrer">{icon}{label}</a>;
  }
  return <details className="qroute-links">
    <summary>{icon}分段导航 · {sections.length}<Icon name="chevron-down" size={12}/></summary>
    <ol>{sections.map(({from,to,url},i)=>{
      const text=stops[from].label+' → '+stops[to].label;
      return <li key={from}>{url?<a href={url} target="_blank" rel="noopener noreferrer"
        title={stops.slice(from,to+1).map(s=>s.label).join(' → ')}>
        <b>{i+1}</b><span>{text}</span><Icon name="external" size={13}/></a>:
        <span>{text} · 请缩短站点名称或地址</span>}</li>;
    })}</ol>
  </details>;
}
