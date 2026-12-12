import {createHash} from 'node:crypto';

const hash = value => createHash('sha256').update(value).digest('hex');
const normalized = name => typeof name === 'string'
  ? name.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'') : '';

export function initializeTravelLandmarks(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS travel_landmarks (
    id TEXT PRIMARY KEY, label TEXT NOT NULL, region TEXT NOT NULL, latitude REAL NOT NULL, longitude REAL NOT NULL,
    feature TEXT NOT NULL, activity TEXT NOT NULL, image_key TEXT, image_season TEXT NOT NULL, revision TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS travel_landmark_names (
    name TEXT NOT NULL, guide_id TEXT NOT NULL, PRIMARY KEY(name,guide_id)
  );
  CREATE TABLE IF NOT EXISTS travel_landmark_anchors (
    guide_id TEXT PRIMARY KEY, source TEXT NOT NULL, search_name TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS travel_scene_places (
    id TEXT PRIMARY KEY, label TEXT NOT NULL, region TEXT NOT NULL, latitude REAL, longitude REAL
  );
  CREATE TABLE IF NOT EXISTS travel_scene_localities (
    place_id TEXT NOT NULL, locality TEXT NOT NULL, PRIMARY KEY(place_id,locality)
  );
  CREATE TABLE IF NOT EXISTS travel_scene_anchors (
    place_id TEXT PRIMARY KEY, source TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS travel_scene_names (
    name TEXT NOT NULL, place_id TEXT NOT NULL, PRIMARY KEY(name,place_id)
  );
  CREATE TABLE IF NOT EXISTS travel_scenes (
    id TEXT PRIMARY KEY, place_id TEXT NOT NULL, activity TEXT NOT NULL, keywords TEXT NOT NULL,
    feature TEXT NOT NULL, season TEXT NOT NULL, is_default INTEGER NOT NULL,
    image_key TEXT NOT NULL, revision TEXT NOT NULL, evidence TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS travel_scenes_by_place ON travel_scenes(place_id);`);
}

// This local import accepts only reviewed, public-facing descriptions. Never store original notes in the recipe ledger.
export function importTravelLandmarks(db, records) {
  initializeTravelLandmarks(db);
  const put=db.prepare(`INSERT INTO travel_landmarks VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
    label=excluded.label,region=excluded.region,latitude=excluded.latitude,longitude=excluded.longitude,
    feature=excluded.feature,activity=excluded.activity,image_key=excluded.image_key,image_season=excluded.image_season,revision=excluded.revision`);
  const clearNames=db.prepare('DELETE FROM travel_landmark_names WHERE guide_id=?');
  const appendName=db.prepare('INSERT OR IGNORE INTO travel_landmark_names VALUES(?,?)');
  const putAnchor=db.prepare('INSERT OR REPLACE INTO travel_landmark_anchors VALUES(?,?,?)');
  const clearAnchor=db.prepare('DELETE FROM travel_landmark_anchors WHERE guide_id=?');
  const image=db.prepare('INSERT OR IGNORE INTO images (key,kind,origin,created,bytes) VALUES(?,?,?,?,?)');
  db.exec('SAVEPOINT import_landmarks');
  try {
    for(const row of records) {
      const {id,label,region,feature,activity,lat,lon,bytes,artSeason=''}=row;
      if(![id,label,feature,activity,region].every(v=>typeof v==='string' && v.trim() && v.length<=300) ||
         ![lat,lon].every(Number.isFinite) || Math.abs(lat)>90 || Math.abs(lon)>180 ||
         !Array.isArray(row.aliases) || !row.aliases.every(v=>typeof v==='string' && v.length<=160))throw Error('地标条目无效');
      let imageKey=null;
      if(bytes) {
        if(!Buffer.isBuffer(bytes)||bytes.length>8000000||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw Error('地标插画格式无效');
        imageKey=hash(bytes);
        image.run(imageKey,'landmark','curated',Date.now(),bytes);
      }
      const revision=hash(JSON.stringify([id,label,region,lat,lon,feature,activity,imageKey,artSeason]));
      if(row.anchor && /^https:\/\//.test(row.anchor)) {
        const searchName=row.aliases.find(v=>/^[A-Za-z]/.test(v))||label;
        putAnchor.run(id,row.anchor,searchName);
      } else clearAnchor.run(id);
      put.run(id,label,region,lat,lon,feature,activity,imageKey,artSeason,revision);
      clearNames.run(id);
      for(const name of [label,...row.aliases])if(normalized(name))appendName.run(normalized(name),id);
    }
    db.exec('RELEASE import_landmarks');
  } catch(error) { db.exec('ROLLBACK TO import_landmarks; RELEASE import_landmarks');throw error; }
}

// The user's local scene collection can hold several distinct pictures for a single POI.
export function importTravelScenes(db, records) {
  initializeTravelLandmarks(db);
  const place=db.prepare(`INSERT INTO travel_scene_places VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
    label=excluded.label,region=excluded.region,latitude=excluded.latitude,longitude=excluded.longitude`);
  const name=db.prepare('INSERT OR IGNORE INTO travel_scene_names VALUES(?,?)');
  const clearNames=db.prepare('DELETE FROM travel_scene_names WHERE place_id=?');
  const clearLocalities=db.prepare('DELETE FROM travel_scene_localities WHERE place_id=?');
  const locality=db.prepare('INSERT OR IGNORE INTO travel_scene_localities VALUES(?,?)');
  const anchor=db.prepare('INSERT OR REPLACE INTO travel_scene_anchors VALUES(?,?)');
  const clearAnchor=db.prepare('DELETE FROM travel_scene_anchors WHERE place_id=?');
  const scene=db.prepare(`INSERT INTO travel_scenes VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
    place_id=excluded.place_id,activity=excluded.activity,keywords=excluded.keywords,feature=excluded.feature,
    season=excluded.season,is_default=excluded.is_default,image_key=excluded.image_key,revision=excluded.revision,evidence=excluded.evidence`);
  const image=db.prepare("INSERT OR IGNORE INTO images(key,kind,origin,created,bytes) VALUES(?,'landmark','curated',?,?)");
  db.exec('SAVEPOINT import_scenes');
  try {
    for(const record of records) {
      const {placeId,label,region,aliases=[],lat=null,lon=null}=record;
      if(![placeId,label,region].every(v=>typeof v==='string' && v.trim() && v.length<=200) ||
        !Array.isArray(aliases) || !aliases.every(v=>typeof v==='string' && v.length<=200) ||
        !(lat===null && lon===null || Number.isFinite(lat) && Math.abs(lat)<=90 && Number.isFinite(lon) && Math.abs(lon)<=180) ||
        !Array.isArray(record.scenes) || !record.scenes.length)throw Error('地点插画资料无效');
      place.run(placeId,label,region,lat,lon);
      clearNames.run(placeId);
      clearLocalities.run(placeId);
      if(record.localities!==undefined && (!Array.isArray(record.localities) || !record.localities.every(v=>typeof v==='string' && v.length<=100)))throw Error('地点所属市区无效');
      for(const v of record.localities || [])if(normalized(v).length>=2)locality.run(placeId,normalized(v));
      if(lat!==null && /^https:\/\//.test(record.anchor || ''))anchor.run(placeId,record.anchor);
      else clearAnchor.run(placeId);
      for(const text of [label,...aliases])if(normalized(text))name.run(normalized(text),placeId);
      for(const item of record.scenes) {
        const {id,activity,feature,keywords=[],season='',evidence=[],bytes}=item;
        if(![id,activity,feature].every(v=>typeof v==='string' && v.trim() && v.length<=400) ||
          !['','spring','summer','autumn','winter'].includes(season) || !Array.isArray(keywords) ||
          !keywords.every(k=>typeof k==='string' && k.length<=100) || !Array.isArray(evidence) ||
          !evidence.every(v=>typeof v==='string' && v.length<=100) || !Buffer.isBuffer(bytes) || bytes.length>8000000 ||
          !bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw Error('玩法插画资料无效');
        const imageKey=hash(bytes);
        const revision=hash(JSON.stringify([placeId,activity,feature,keywords,season,imageKey]));
        image.run(imageKey,Date.now(),bytes);
        scene.run(id,placeId,activity,JSON.stringify(keywords),feature,season,item.isDefault?1:0,imageKey,revision,JSON.stringify(evidence));
      }
    }
    db.exec('RELEASE import_scenes');
  } catch(error) {db.exec('ROLLBACK TO import_scenes; RELEASE import_scenes');throw error;}
}

function pointFits(stop,entry) {
  if(![stop.lat,stop.lon,entry.latitude,entry.longitude].every(Number.isFinite))return undefined;
  const dx=(stop.lon-entry.longitude)*Math.cos(stop.lat*Math.PI/180);
  return 111.32*Math.hypot(dx,stop.lat-entry.latitude)<=25;
}

const explicitSeason=[
  [/春|spring/i,'spring'],[/夏|summer/i,'summer'],[/秋|autumn|fall/i,'autumn'],[/冬|winter/i,'winter']
];
function suitableSeason(asset,requested) {
  if(!asset || !requested || /^(natural daylight|local natural colors)$/i.test(requested))return true;
  return explicitSeason.find(([pattern])=>pattern.test(requested))?.[1]===asset;
}

// Independent names are exact matches. A definite Google position outside the locality always disqualifies a match.
export function travelLandmarksForStops(db,stops,season) {
  if(!Array.isArray(stops)||stops.length>100)return [];
  const find=db.prepare('SELECT l.*,s.source,s.search_name FROM travel_landmark_names a JOIN travel_landmarks l ON l.id=a.guide_id LEFT JOIN travel_landmark_anchors s ON s.guide_id=l.id WHERE a.name=?');
  const findPlaces=db.prepare('SELECT p.*,a.source FROM travel_scene_places p JOIN travel_scene_names n ON p.id=n.place_id LEFT JOIN travel_scene_anchors a ON a.place_id=p.id WHERE n.name=?');
  const findScenes=db.prepare('SELECT * FROM travel_scenes WHERE place_id=? ORDER BY is_default DESC,id');
  const localities=db.prepare('SELECT locality FROM travel_scene_localities WHERE place_id=?');
  return stops.map(stop=>{
    if(!stop||typeof stop!=='object')return null;
    const candidates=new Map();
    const scenePlaces=new Map();
    const names=[stop.label,stop.googleName,stop.originPoint?.label,stop.searchName]
      .filter(text=>typeof text==='string')
      .flatMap(text=>[text,text.split(/[（(｜|]|\s[·—]\s/u,1)[0]]);
    for(const text of new Set(names)) {
      const name=normalized(text.slice(0,220));
      if(!name)continue;
      for(const p of findPlaces.all(name)) {
        const fits=pointFits(stop,p);
        const hasVerifiedPoint=Boolean(stop.placeId) && Number.isFinite(stop.lat) && Number.isFinite(stop.lon);
        if(fits===false || (fits===undefined && name!==normalized(p.label) && !(hasVerifiedPoint && name===normalized(stop.googleName))))continue;
        // An unlocated scene cannot verify a concrete Maps pin. Keep the located pin authoritative.
        if(fits===undefined && Number.isFinite(stop.lat) && Number.isFinite(stop.lon) && !Number.isFinite(p.latitude)) {
          const verifiedName=normalized(stop.googleName);
          const address=normalized(stop.address);
          if(!stop.placeId || verifiedName!==name || !address ||
            !localities.all(p.id).some(x=>address.includes(x.locality)))continue;
        }
        scenePlaces.set(p.id,p);
      }
      for(const row of find.all(name)) {
        const fits=pointFits(stop,row);
        // Common translated nicknames require a location; a full canonical name can work offline.
        if(fits===false || (fits===undefined && name!==normalized(row.label)))continue;
        candidates.set(row.id,row);
      }
    }
    if(candidates.size>1 || scenePlaces.size>1)return null;
    const row=candidates.values().next().value;
    const p=scenePlaces.values().next().value;
    if(p && (!row || normalized(p.label)===normalized(row.label))) {
      const namedHints=[stop.label,stop.searchName].filter(v=>typeof v==='string' && !findPlaces.all(normalized(v)).some(candidate=>candidate.id===p.id));
      const hint=normalized([stop.activity,stop.landmark,...namedHints].filter(v=>typeof v==='string').join(' '));
      let selected, rank=-1;
      for(const scene of findScenes.all(p.id)) {
        if(!suitableSeason(scene.season,season))continue;
        const tags=[scene.activity,...JSON.parse(scene.keywords)].map(normalized).filter(t=>t && t!==normalized(p.label));
        const specificity=Math.max(0,...tags.filter(t=>hint.includes(t)).map(t=>t.length));
        const seasonal=scene.season && explicitSeason.some(([pattern,key])=>key===scene.season && pattern.test(season||''));
        const score=specificity?100+specificity:seasonal?10:scene.is_default?1:0;
        if(score>0 && score>rank){selected=scene;rank=score;}
      }
      if(selected) {
        const anchor=row?.source ? {label:row.search_name,lat:row.latitude,lon:row.longitude,source:row.source}
          : p.source ? {label:p.label,lat:p.latitude,lon:p.longitude,source:p.source} : undefined;
        return {id:'scene:'+selected.id,revision:selected.revision,feature:selected.feature,activity:selected.activity,hasImage:true,
          ...(anchor && {anchor})};
      }
    }
    if(!row)return null;
    return {id:row.id,revision:row.revision,feature:row.feature,activity:row.activity,
      ...(row.source&&{anchor:{label:row.search_name,lat:row.latitude,lon:row.longitude,source:row.source}}),
      hasImage:Boolean(row.image_key)&&suitableSeason(row.image_season,season)};
  });
}

export function travelLandmarkImage(db,guide,season) {
  if(!guide || typeof guide.id!=='string' || typeof guide.revision!=='string')return;
  if(guide.id.startsWith('scene:')) {
    const scene=db.prepare(`SELECT s.season,i.key,i.bytes FROM travel_scenes s JOIN images i ON i.key=s.image_key
      WHERE s.id=? AND s.revision=? AND i.origin='curated' AND i.kind='landmark'`).get(guide.id.slice(6),guide.revision);
    if(scene && suitableSeason(scene.season,season))return {origin:'curated',key:scene.key,cached:true,image:Buffer.from(scene.bytes).toString('base64')};
    return;
  }
  const row=db.prepare(`SELECT i.key,i.bytes,l.image_season FROM travel_landmarks l JOIN images i ON i.key=l.image_key
    WHERE l.id=? AND l.revision=? AND i.origin='curated' AND i.kind='landmark'`).get(guide.id,guide.revision);
  if(row&&suitableSeason(row.image_season,season))return {origin:'curated',key:row.key,cached:true,image:Buffer.from(row.bytes).toString('base64')};
}
