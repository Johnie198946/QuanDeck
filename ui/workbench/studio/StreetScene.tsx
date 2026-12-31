import {useEffect,useState} from 'react';
import {desktopHost} from '../../../src/integration/desktop';
import {useOnline} from '../../../src/components/layout/useOnline';
import type {TravelProfile} from '../../../src/data/travelStudio';

// A camera close to a shop can be looking elsewhere. Do not put a street
// frame in the cover, the user's album or the exported travel guide.
export function StreetScene({scene}:{scene:NonNullable<TravelProfile['streetScene']>}){
  const [expanded,toggle]=useState(false);
  const [image,setImage]=useState<string>();
  const online=useOnline();
  const valid=/^https:\/\/www\.mapillary\.com\/app\/\?pKey=[1-9]\d{3,21}$/.test(scene.page)&&
    scene.license==='https://creativecommons.org/licenses/by-sa/4.0/'&&!!scene.credit;
  useEffect(()=>{
    if(!valid||!online||!expanded||image!==undefined)return;
    let current=true;
    const job=desktopHost()?.travelPicture?.(scene.page,true);
    if(!job){setImage('');return}
    void job.then(data=>{if(current)setImage(data?.startsWith('data:image/jpeg;base64,')?data:'')},
      ()=>{if(current)setImage('')});
    return ()=>{current=false};
  },[scene.page,online,expanded,valid,image]);
  if(!valid)return null;
  return <details className="qds-sources" onToggle={event=>toggle(event.currentTarget.open)}>
    <summary>{scene.caption} · Mapillary</summary>
    {image?<img src={image} alt={scene.caption} className="w-full rounded-lg" onError={()=>setImage('')}/>:
      <p>{!online?'联网后可查看街景。':image===undefined?'正在读取街景…':'请打开原图查看街景。'}</p>}
    <a href={scene.page} target="_blank" rel="noreferrer">{scene.credit} ↗</a>
    {' · '}<a href={scene.license} target="_blank" rel="noreferrer">{scene.lic}</a>
  </details>;
}
