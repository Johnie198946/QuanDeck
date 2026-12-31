// Mapillary URLs returned by the graph are signed and expire. Only the
// public image page, credit and licence can cross the native boundary.
const imageKey=/^[1-9]\d{3,21}$/;
const pageFor=id=>'https://www.mapillary.com/app/?pKey='+id;
const active=new Map();

function candidate(item,point,bound){
  if(typeof item?.id!=='string'||!imageKey.test(item.id)||bound&&item.id!==bound||
    item.license&&!['CC BY-SA 4.0','CC-BY-SA-4.0'].includes(item.license))return;
  const location=item.computed_geometry||item.geometry;
  if(location?.type!=='Point'||!Array.isArray(location.coordinates)||location.coordinates.length!==2||
    !location.coordinates.every(Number.isFinite))return;
  const [x,y]=location.coordinates;
  const east=111320*(point[0]-x)*Math.cos(y*Math.PI/180),north=111320*(point[1]-y);
  const meters=Math.hypot(east,north);
  if(meters>(bound?50:24))return;
  // A street-level view along the street is not proof of the storefront.
  // For unbound frames require the camera to face the public point.
  const heading=item.computed_compass_angle??item.compass_angle;
  if(!bound&&!item.is_pano){
    if(!Number.isFinite(heading)||heading<0||heading>360||meters<2)return;
    const angle=Math.atan2(east,north)*180/Math.PI;
    if(Math.abs((angle-heading+900)%360-180)>32)return;
  }
  const author=item.creator?.username;
  if(typeof author!=='string'||!/^[\p{L}\p{N}._ -]{1,70}$/u.test(author))return;
  let thumb;
  try{thumb=new URL(item.thumb_1024_url)}catch{return}
  if(thumb.protocol!=='https:'||thumb.username||thumb.password||thumb.port||thumb.hash||
    !/^(?:[a-z0-9-]+\.)+(?:fbcdn\.net|mapillary\.com)$/.test(thumb.hostname)||
    thumb.searchParams.has('access_token')||thumb.href.length>3000)return;
  const page=pageFor(item.id);
  const caption=bound?'地点实景':'周边街景 · 距地图标记约 '+Math.round(meters)+' 米';
  return {meters,thumb:thumb.href,scene:{page,caption,credit:author+' · Mapillary',lic:'CC BY-SA 4.0',
    license:'https://creativecommons.org/licenses/by-sa/4.0/'}};
}

export async function streetPhoto(open,request,token,signal){
  if(!token||!/^[-\w|.=]{8,512}$/.test(token)||!open||!Array.isArray(open.point)||
    open.point.length!==2||!open.point.every(Number.isFinite))return;
  const {street,point}=open;
  if(street&&!imageKey.test(street))return;
  const fields='id,geometry,computed_geometry,compass_angle,computed_compass_angle,is_pano,creator,thumb_1024_url';
  const params=street?{fields}:{fields,lat:String(point[1]),lng:String(point[0]),radius:'24',limit:'5'};
  const data=await request('https://graph.mapillary.com/'+(street||'images')+'?'+new URLSearchParams(params),signal,
    {Authorization:'OAuth '+token});
  signal.throwIfAborted();
  const rows=street?[data]:data?.data;
  if(!Array.isArray(rows)||rows.length>5)return;
  const best=rows.map(item=>candidate(item,point,street)).filter(Boolean).sort((a,b)=>a.meters-b.meters)[0];
  if(!best)return;
  if(active.size>=64)active.delete(active.keys().next().value);
  const lifetime=10*60*1000;
  const entry={thumb:best.thumb,expires:Date.now()+lifetime};
  const page=best.scene.page;
  active.set(page,entry);
  setTimeout(()=>{if(active.get(page)===entry)active.delete(page)},lifetime).unref();
  return best.scene;
}

// Never follow a URL supplied by the renderer, nor pass a graph token to a CDN.
export async function streetPreview(page,fetcher=fetch){
  const hit=active.get(page);
  if(!hit||Date.now()>=hit.expires){active.delete(page);return ''}
  const res=await fetcher(hit.thumb,{redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(4500)});
  if(!res.ok||res.headers.get('content-type')?.split(';')[0]!=='image/jpeg'||Number(res.headers.get('content-length'))>4*1024*1024){
    await res.body?.cancel();return '';
  }
  const chunks=[];
  let bytes=0;
  for await(const chunk of res.body){
    bytes+=chunk.byteLength;
    if(bytes>4*1024*1024)return '';
    chunks.push(chunk);
  }
  const image=Buffer.concat(chunks);
  if(image.length<3000||image.subarray(0,3).toString('hex')!=='ffd8ff')return '';
  return 'data:image/jpeg;base64,'+image.toString('base64');
}
