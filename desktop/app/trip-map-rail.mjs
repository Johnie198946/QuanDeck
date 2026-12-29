import {railTracks} from './travel-track.mjs';

// Match independent railway geometry in a single worker for the whole
// comparison. A route number is timetable evidence, not a shape.
function station(value){
  const s=value.normalize('NFKC').replace(/\s*\((?:阪急|京都市营|京都市営|JR|大阪|京都)\)$/,'').replace(/[站駅]$/,'');
  return s.replaceAll('馆','館').replaceAll('驿','駅').replaceAll('泽','沢').replaceAll('乌','烏').replaceAll('冈','岡').replaceAll('长','長').replaceAll('岛','島').replaceAll('桥','橋')+'駅';
}
export async function attachMapTracks(result,root){
  const {stops,options}=result;
  if(!root||result.provider!=='google'||result.mode!=='transit'||stops.length!==2||
    !stops.every(p=>p.lat>=24&&p.lat<=46&&p.lon>=122&&p.lon<=148))return result;
  const refs=[],hints=[],ground={points:[]};
  const days=options.map((option,i)=>{
    const events=[];
    for(const [n,step] of option.steps.entries()){
      if(step.mode!=='rail'||!step.from?.name||!step.to?.name)continue;
      const from=station(step.from.name),to=station(step.to.name);
      const hint=(step.service||'').replace(/函馆/g,'函館').replace(/奥羽本线/g,'奥羽線').replace(/新干线/g,'新幹線').replace(/JR京都线/g,'東海道線').replace(/乌丸线/g,'烏丸線').replace(/阪急京都线/g,'阪急京都線');
      const via=step.stops[0]?.name&&station(step.stops[0].name);
      refs.push({i,k:events.length,step,from,to,via});
      events.push(['','','train',hint,from,to]);
      // Through services may join the advertised line only after the
      // first stop. Keep the independently matched stretch separate.
      if(via)events.push(['','','train',hint,via,to]);
      if(n===0)hints.push({name:from,xy:[stops[0].lon,stops[0].lat]});
      if(n===option.steps.length-1)hints.push({name:to,xy:[stops[1].lon,stops[1].lat]});
    }
    return {events};
  });
  if(!refs.length)return result;
  const matches=await railTracks({area:'日本',days},ground,root,s=>s,AbortSignal.timeout(9500),hints).catch(()=>[]);
  for(const {i,k,step,from,to,via} of refs){
    const found=matches.find(track=>track.i===i&&track.k===k);
    if(found){
      const {company,line,points,edition}=found;
      step.railway={company,line,points,edition};
    }else if(via){
      const part=matches.find(track=>track.i===i&&track.k===k+1);
      const origin=ground.points.find(p=>p.name===from&&p.reference);
      if(part&&origin&&Math.hypot(part.points[0][0]-origin.xy[0],part.points[0][1]-origin.xy[1])<.25){
        const {company,line,points,edition}=part;
        step.railwayFrom={...step.stops[0],lon:points[0][0],lat:points[0][1],rail:true};
        step.railway={company,line,points,edition};
        Object.assign(step.to,{lon:points.at(-1)[0],lat:points.at(-1)[1],rail:true});
      }
    }
    for(const [side,name,at] of [['from',from,0],['to',to,-1]]){
      const xy=found?.points.at(at)||ground.points.find(p=>p.name===name&&p.reference)?.xy;
      if(xy&&!step[side].rail)Object.assign(step[side],{lon:xy[0],lat:xy[1],rail:true});
    }
  }
  return result;
}
