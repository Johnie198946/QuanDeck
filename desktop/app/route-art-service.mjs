import {initializeTravelLandmarks,travelLandmarksForStops,travelLandmarkImage} from './travel-landmark-library.mjs';
import {nextDirectTrains} from './travel-evidence.mjs';
import {publicStationPosition,itineraryRail} from './travel-track.mjs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createMapKeyFile} from './map-key-file.mjs';
import {kyotoRailAlignment} from './kyoto-rail-reference.mjs';
import {atlasPrompt,atlasArtVersion} from './route-art-prompts.mjs';

const hash=value=>createHash('sha256').update(value).digest('hex');
const pngHeader=Buffer.from([137,80,78,71,13,10,26,10]);
const limited=(value,length)=>typeof value==='string'?value.slice(0,length):'';
const DAY=86400000;
const requestHeaders={'User-Agent':'QuanDeck route illustrations (https://github.com/Johnie198946/QuanDeck)'};
async function publicFetch(url,ms=9000) {
  const transports=[fetch];
  // System proxy and network policies can differ between Node and the desktop Chromium session.
  if(process.versions.electron){
    const {net}=await import('electron');
    // Desktop map requests should honor the system proxy immediately.
    // These are public tiles, independent of any signed-in web session.
    const system=(input,options)=>net.fetch(input,{...options,credentials:'omit'});
    if(url.startsWith('https://tiles.openfreemap.org/'))transports.unshift(system);
    else transports.push(system);
  }
  for(const transport of transports){
    try{
      const response=await transport(url,{headers:requestHeaders,signal:AbortSignal.timeout(ms)});
      if(response.ok)return response;
    }catch{/* Try the system-aware transport in Electron when available. */}
  }
  throw Error('地理服务暂不可用');
}
function point(value) {
  return Array.isArray(value)&&value.length===2&&value.every(Number.isFinite)&&Math.abs(value[0])<=180&&Math.abs(value[1])<=85.052;
}
function photo(value) {
  if(typeof value!=='string'||value.length>14000000) throw Error('无效的插画');
  const bytes=Buffer.from(value,'base64');
  if(!bytes.subarray(0,8).equals(pngHeader))throw Error('插画必须是 PNG');
  return bytes;
}
// Artwork identity is local. Provider IDs and source links stay outside the image prompt.
function landmarkReferences(request,bundled){
  if(request.kind!=='landmark')return [];
  const input=request.input;
  const version=[atlasArtVersion,'landmark'];
  if(bundled){
    const digest=hash(bundled);
    return [hash(JSON.stringify([...version,'curated',digest])),hash(JSON.stringify([...version,'curated',digest,input.season]))];
  }
  const recipe=atlasPrompt('landmark',{...input,place:'{place}'});
  return landmarkLocations(request).map(location=>hash(JSON.stringify([...version,recipe,...location])));
}
function landmarkLocations(request){
  const locations=[];
  const id=limited(request.landmarkPlaceId,400);
  if(id)locations.push(['place-id',id]);
  try {
    const [label,coordinate]=JSON.parse(request.identity);
    if(typeof label==='string'&&label.trim()&&point(coordinate)){
      locations.push(['coordinate',label.normalize('NFKC').toLowerCase().trim(),coordinate.map(n=>Number(n.toFixed(5)))]);
    }
  }catch{/* Older free-form identities continue to use their original content address. */}
  return locations;
}

const sceneRef=(style,season,location)=>hash(JSON.stringify([style,season,...location]));
function initializeLandmarkScenes(database){
  if(database.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='landmark_scenes'").get())return;
  database.exec('BEGIN');
  try{
    database.exec('CREATE TABLE landmark_scenes (ref TEXT NOT NULL,place_id TEXT NOT NULL,image_key TEXT NOT NULL,PRIMARY KEY(ref,place_id,image_key))');
    const insert=database.prepare('INSERT OR IGNORE INTO landmark_scenes VALUES(?,?,?)');
    // Node 22 can finalize a temporary StatementSync while its iterator is
    // live. Read only recipe metadata here, never the image bytes.
    const rows=database.prepare(`SELECT r.key,r.style,r.parameters,r.identity,l.place_id
      FROM image_recipes r JOIN images i ON i.key=r.key
      LEFT JOIN landmark_refs l ON l.image_key=i.key AND l.place_id<>''
      WHERE i.kind='landmark'`).all();
    for(const row of rows){
      const placeId=row.place_id||'';
      const locations=landmarkLocations({identity:row.identity,landmarkPlaceId:placeId});
      const {season}=JSON.parse(row.parameters);
      for(const location of locations)insert.run(sceneRef(row.style,season,location),placeId,row.key);
    }
    database.exec('COMMIT');
  }catch(error){database.exec('ROLLBACK');throw error;}
}

export function registerRouteArtService(handle,{profileDir,safeStorage}) {
  const keyFile=createMapKeyFile(join(profileDir,'route-illustration.key'),safeStorage);
  let database,template;
  const ongoing=new Map();
  function db(){
    if(!database){
      database=new DatabaseSync(join(profileDir,'route-artwork.sqlite3'));
      database.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS images (key TEXT PRIMARY KEY,kind TEXT NOT NULL,origin TEXT NOT NULL,created INTEGER NOT NULL,bytes BLOB NOT NULL); CREATE TABLE IF NOT EXISTS geography (key TEXT PRIMARY KEY,created INTEGER NOT NULL,bytes BLOB NOT NULL)');
      database.exec('CREATE TABLE IF NOT EXISTS landmark_refs (ref TEXT PRIMARY KEY, image_key TEXT NOT NULL, place_id TEXT NOT NULL)');
      database.exec('CREATE TABLE IF NOT EXISTS image_recipes (key TEXT PRIMARY KEY,style TEXT NOT NULL,identity TEXT NOT NULL,parameters TEXT NOT NULL,prompt TEXT NOT NULL)');
      initializeLandmarkScenes(database);
      initializeTravelLandmarks(database);
    }
    return database;
  }
  function once(key,op) {
    if(!ongoing.has(key)) ongoing.set(key,Promise.resolve().then(op).finally(()=>ongoing.delete(key)));
    return ongoing.get(key);
  }
  function geographic(key,load,days=30) {
    return once(key,async()=>{
      const old=db().prepare('SELECT bytes,created FROM geography WHERE key=?').get(key);
      if(old&&Date.now()-old.created<days*DAY)return Buffer.from(old.bytes);
      try {
        const data=Buffer.from(await load());
        if(!data.length||data.length>5000000)throw Error('地理数据格式错误');
        db().prepare('INSERT OR REPLACE INTO geography VALUES(?,?,?)').run(key,Date.now(),data);
        if(db().prepare('SELECT count(*) AS n FROM geography').get().n>1400)
          db().exec('DELETE FROM geography WHERE key IN (SELECT key FROM geography ORDER BY created LIMIT 200)');
        return data;
      } catch(error){if(old)return Buffer.from(old.bytes);throw error;}
    });
  }
  async function tileTemplate(){
    if(!template) template=geographic('openfreemap/planet',async()=>(await publicFetch('https://tiles.openfreemap.org/planet')).arrayBuffer(),1).then(bytes=>JSON.parse(bytes)).then(data=>{
      const url=data.tiles?.find(t=>/^https:\/\/tiles\.openfreemap\.org\/planet\/[\w-]+\/\{z\}\/\{x\}\/\{y\}\.pbf$/.test(t));
      if(!url)throw Error('无法获取公开地形图');
      return url;
    }).catch(e=>{template=undefined;throw e;});
    return template;
  }
  handle('route-art-tile',async({z,x,y,vectorOnly})=>{
    if(![z,x,y].every(Number.isInteger)||z<0||z>14||x<0||y<0||x>=2**z||y>=2**z)throw Error('无效的图幅');
    const id=z+'/'+x+'/'+y;
    const [vector,relief]=await Promise.all([
      geographic('osm/'+id,async()=>{const u=await tileTemplate();return (await publicFetch(u.replace('{z}',z).replace('{x}',x).replace('{y}',y))).arrayBuffer();}).catch(()=>null),
      vectorOnly===true?null:geographic('dem/'+id,async()=>(await publicFetch('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/'+id+'.png')).arrayBuffer(),365).catch(()=>null)
    ]);
    return {vector:vector?.toString('base64'),relief:relief?.toString('base64')};
  });
  handle('route-art-place',async input=>{
    const term=limited(input,240).trim(); if(!term)return;
    try{
      const bytes=await geographic('place/'+term,async()=>{
        const url=new URL('https://photon.komoot.io/api/');url.searchParams.set('q',term);url.searchParams.set('limit','1');
        const result=(await (await publicFetch(url)).json()).features?.[0];
        if(!point(result?.geometry?.coordinates))throw Error('未定位');
        return JSON.stringify({coordinate:result.geometry.coordinates,region:[result.properties.city,result.properties.state,result.properties.country].filter(Boolean).join(', '),label:result.properties.name});
      });
      return JSON.parse(bytes);
    } catch{return null;}
  });
  handle('route-later-trains',input=>nextDirectTrains(input));
  handle('route-itinerary-rail',pairs=>itineraryRail(profileDir,pairs));
  handle('route-rail-station',label=>publicStationPosition(profileDir,label));
  handle('route-art-track',async({from,to,mode,service})=>{
    if(!point(from)||!point(to))return [];
    if(mode==='rail'){
      const path=kyotoRailAlignment(from,to,limited(service,120));
      if(path.length>1)return path;
    }
    if(['rail','bus','transit','ferry'].includes(mode)){
      const identity=JSON.stringify([from,to,mode,limited(service,120)]);
      try{
        const record=JSON.parse(await geographic('transit/'+identity,async()=>{
          const {publicTransitShape}=await import('./public-transit-shape.mjs');
          let source;
          const points=await publicTransitShape(from,to,mode,limited(service,120),(url,options)=>fetch(url,{...options,headers:{...requestHeaders,...options?.headers}}),evidence=>{source=evidence;});
          if(points.length<2)throw Error('未查到公共交通线路');
          return JSON.stringify({points,source});
        }));
        return Array.isArray(record)?record:record.points;
      }catch{return [];}
    }
    if(!['driving','walking','cycling'].includes(mode))return [];
    const profile={driving:'driving',walking:'foot',cycling:'bike'}[mode];
    const pair=[from,to].map(p=>p.map(n=>n.toFixed(5)).join(',')).join(';');
    const hosts=mode==='driving'?['https://routing.openstreetmap.de/routed-car/route/v1/driving/','https://router.project-osrm.org/route/v1/driving/']
      :['https://routing.openstreetmap.de/routed-'+profile+'/route/v1/'+profile+'/'];
    try {
      const bytes=await geographic('osrm-full/'+mode+'/'+pair,async()=>{
        for(const host of hosts){
          try{
            const data=await (await publicFetch(host+pair+'?overview=full&geometries=geojson',10000)).json();
            const path=data.routes?.[0]?.geometry?.coordinates;
            if(data.code==='Ok'&&Array.isArray(path)&&path.length>=2&&path.every(point))return JSON.stringify(path);
          }catch{/* Try the next independent deployment with the same transport profile. */}
        }
        throw Error('未查到道路');
      });
      return JSON.parse(bytes);
    } catch{return [];}
  });
  const environmentKey=()=>process.env.QUANDECK_ATLAS_OPENAI_KEY?.trim();
  const enabled=()=>Boolean(environmentKey()||keyFile.exists());
  handle('route-art-guides',({stops,season})=>travelLandmarksForStops(db(),stops,season));
  const artStatus = () => ({enabled:enabled(), stored:keyFile.exists(), external:!!environmentKey()});
  handle('route-art-status',artStatus);
  handle('route-art-configure',async key=>{
    if (typeof key !== 'string') throw Error('请提供有效的插画密钥。');
    if (key) await keyFile.save(key);
    else keyFile.clear();
    return artStatus();
  });
  handle('route-art-image',async request=>{
    const {kind,input}=request;
    if(!['landmark','landscape'].includes(kind)||!input||JSON.stringify(input).length>40000)throw Error('无效的插画参数');
    if(kind==='landmark' && request.travelGuide) {
      const reviewed=travelLandmarkImage(db(),request.travelGuide,input.season);
      if(reviewed)return reviewed;
    }
    const prompt=atlasPrompt(kind,input);
    const guide=request.guide?photo(request.guide):undefined;
    const bundled=request.bundled&&kind==='landmark'?photo(request.bundled):undefined;
    const terrain=request.terrain&&kind==='landmark'?photo(request.terrain):undefined;
    const legacyKey=hash([atlasArtVersion,kind,limited(request.identity,400),prompt,guide?hash(guide):'',bundled?hash(bundled):''].join('\n'));
    const refs=landmarkReferences(request,bundled);
    const placeId=limited(request.landmarkPlaceId,400);
    const locations=kind==='landmark'?landmarkLocations(request):[];
    const scenes=locations.map(location=>sceneRef(atlasArtVersion,input.season,location));
    const geoIndex=locations.findIndex(([type])=>type==='coordinate');
    const owners=geoIndex<0?[]:db().prepare("SELECT DISTINCT place_id FROM landmark_scenes WHERE ref=? AND place_id<>''")
      .all(scenes[geoIndex]).map(row=>row.place_id);
    const ambiguous=!placeId&&owners.length>1;
    const otherPlace=placeId&&owners.some(owner=>owner!==placeId);
    let key=legacyKey;
    if(refs.length){
      const find=db().prepare('SELECT image_key,place_id FROM landmark_refs WHERE ref=?');
      const known=refs.map(ref=>find.get(ref)).find(row=>row&&(bundled||(!ambiguous&&
        (!placeId||row.place_id===placeId||(!row.place_id&&!otherPlace)))));
      const hasLegacy=!ambiguous&&!otherPlace&&db().prepare(`SELECT 1 FROM images WHERE key=? AND NOT EXISTS (
        SELECT 1 FROM landmark_refs WHERE image_key=images.key AND ?<>'' AND place_id<>'' AND place_id<>?
      )`).get(legacyKey,placeId,placeId);
      key=known?.image_key??(hasLegacy?legacyKey:ambiguous?hash('unresolved/'+refs[0]):refs[0]);
    }
    if(!bundled&&scenes.length&&!ambiguous){
      // A verified place ID may adopt an anonymous drawing until the same coordinate has a conflicting owner.
      const findScene=db().prepare(`SELECT images.key FROM landmark_scenes s JOIN images ON images.key=s.image_key
        WHERE s.ref=? AND images.origin IN ('curated','generated') AND
        (?='' OR s.place_id=? OR (s.place_id='' AND ?=0))
        ORDER BY CASE images.origin WHEN 'curated' THEN 0 ELSE 1 END, images.created DESC LIMIT 1`);
      for(const scene of scenes){
        const match=findScene.get(scene,placeId,placeId,Number(Boolean(otherPlace)));
        if(match){key=match.key;break;}
      }
    }
    const recordRefs=()=>{
      const insert=db().prepare("INSERT INTO landmark_refs(ref,image_key,place_id) VALUES(?,?,?) ON CONFLICT(ref) DO UPDATE SET place_id=excluded.place_id WHERE landmark_refs.image_key=excluded.image_key AND landmark_refs.place_id=''");
      for(const ref of refs)insert.run(ref,key,bundled?'':placeId);
      const bind=db().prepare('INSERT OR IGNORE INTO landmark_scenes(ref,place_id,image_key) VALUES(?,?,?)');
      for(const scene of scenes)bind.run(scene,placeId,key);
    };
    // A cache probe cannot block a concurrent request that can actually paint the missing image.
    if(request.lookupOnly&&!bundled&&!ongoing.has(key)&&!db().prepare('SELECT 1 FROM images WHERE key=?').get(key))
      return {origin:'unconfigured',key};
    const result=await once(key,async()=>{
      db().prepare('INSERT OR IGNORE INTO image_recipes VALUES(?,?,?,?,?)').run(key,atlasArtVersion,limited(request.identity,400),JSON.stringify(input),prompt);
      const cached=db().prepare('SELECT origin,bytes FROM images WHERE key=?').get(key);
      if(cached&&(cached.origin!=='terrain'||!enabled()||request.terrainOnly)){
        return {origin:cached.origin,image:Buffer.from(cached.bytes).toString('base64'),key,cached:true};
      }
      if(request.lookupOnly&&!bundled&&!cached)return {origin:'unconfigured',key};
      const guideBytes=guide||terrain||(cached?.origin==='terrain'?Buffer.from(cached.bytes):undefined);
      let bytes=bundled;
      let origin='curated';
      if(!bytes&&terrain&&(request.terrainOnly||!enabled())){bytes=terrain;origin='terrain';}
      if(!bytes&&request.terrainOnly)return {origin:'unconfigured',key};
      if(!bytes) {
        if(!enabled())return {origin:'unconfigured',key};
        const apiKey=environmentKey()||await keyFile.read();
        const model='gpt-image-1.5';
        const headers={Authorization:'Bearer '+apiKey};
        let body,method;
        if(kind==='landscape'||guideBytes) {
          if(!guideBytes)throw Error('地景绘制需要地理参考图');
          body=new FormData();
          body.set('model',model);body.set('prompt',prompt);body.set('size',kind==='landscape'?'1536x1024':'1024x1024');body.set('quality','medium');if(kind==='landmark')body.set('background','transparent');body.set('image',new Blob([guideBytes],{type:'image/png'}),'geography.png');
          method='edits';
        } else {
          headers['Content-Type']='application/json';
          body=JSON.stringify({model,prompt,size:'1024x1024',background:'transparent',quality:'medium',output_format:'png'});
          method='generations';
        }
        try{
          const res=await fetch('https://api.openai.com/v1/images/'+method,{method:'POST',headers,body,signal:AbortSignal.timeout(180000)});
          if(!res.ok)return {origin:'failed',key};
          bytes=photo((await res.json())?.data?.[0]?.b64_json);
          origin='generated';
        } catch{return {origin:'failed',key};}
      }
      db().prepare('INSERT OR REPLACE INTO images VALUES(?,?,?,?,?)').run(key,kind,origin,Date.now(),bytes);
      return {origin,image:bytes.toString('base64'),key,cached:false};
    });
    if(result.image&&kind==='landmark'&&!ambiguous)recordRefs();
    return result;
  });
  return ()=>database?.close();
}
