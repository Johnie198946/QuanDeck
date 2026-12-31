// On-device Overpass subset for @cyanheads/openstreetmap-mcp-server 0.7.7.
// Only the exact, short-lived, server-generated area queries can be executed.
// Never accept caller-supplied QL, pathnames, SQL fragments or remote URLs.
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {DatabaseSync} from 'node:sqlite';

const normalize=s=>s.normalize('NFKC').toLowerCase().trim();
// A bare 京都 in the public travel vocabulary is 京都市. One other
// municipality has the Chinese alias 京都町, so stripping 町 would collide.
const alias=new Map([['京都','京都市'],['飞驒高山','高山市'],['二世谷','ニセコ町'],['石垣岛','石垣市'],
  ['滋贺','滋賀県'],['东京','東京都'],['鹿儿岛','鹿児島市'],['神户','神戸市'],['神戸','神戸市'],
  ['横滨','横浜市'],['横浜','横浜市'],['冲绳','沖縄県'],['yokohama','横浜市'],['高山','高山市']]);
const fields='kind,id,lat,lon,tags,bounds';
const credit='© OpenStreetMap contributors · ODbL 1.0';
const license='https://www.openstreetmap.org/copyright';
export const attribution={credit,license};

function element(row){
  const {kind:type,id,lat,lon,tags}=row;
  const base={type,id,tags:JSON.parse(tags)};
  if(type==='relation'){
    const [minlat,minlon,maxlat,maxlon]=JSON.parse(row.bounds);
    return {...base,bounds:{minlat,minlon,maxlat,maxlon}};
  }
  return {...base,...type==='node'?{lat,lon}:{center:{lat,lon}}};
}

function overpass(city,rows){
  const {id,name,stamp}=city;
  return {
    version:0.6,generator:'QuanDeck local named POI index',osm3s:{
      timestamp_osm_base:stamp,timestamp_areas_base:stamp,copyright:credit+' '+license
    },
    elements:[
      {type:'count',id:0,tags:{total:'1'}},
      {type:'scope',id,tags:{name,boundary:'administrative',admin_level:String(city.level)}},
      ...rows.map(element),{type:'area_crossing',id:0}
    ]
  };
}

export async function openIndex(path){
  const db=new DatabaseSync(path,{readOnly:true,allowExtension:false});
  db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;');
  if(db.prepare('PRAGMA user_version').get().user_version!==4)throw Error('Unsupported OSM index');
  const cities=db.prepare('SELECT id,name,zh,en,stamp,level FROM cities').all();
  const geo=new Map([[7,new Map()],[4,new Map()]]);
  for(const entry of cities){
    const group=geo.get(entry.level);
    for(const key of [entry.name,entry.zh,entry.en].filter(Boolean)){
      const label=normalize(key);
      const base=label.replace(entry.level===7?/[市町村区]$/u:/[県县府都]$/u,'');
      for(const name of new Set([label,base])){
        const prior=group.get(name);
        group.set(name,prior===undefined||prior===entry?entry:null);
      }
    }
  }
  const byTag=new Map(),byId=new Map(),byName=new Map();
  for(const [level,column] of [[7,'city'],[4,'prefecture']]){
    const prefix='SELECT '+fields+' FROM features WHERE '+column+'=?';
    byTag.set(level,db.prepare(prefix+' AND category=? AND subtype=? ORDER BY quality DESC,id LIMIT 64'));
    byName.set(level,db.prepare('SELECT f.kind,f.id,f.lat,f.lon,f.tags,f.bounds FROM names n JOIN features f '+
      'ON f.kind=n.kind AND f.id=n.id WHERE n.label=? AND f.'+column+'=? ORDER BY f.quality DESC,f.id LIMIT ?'));
    byId.set(level,db.prepare(prefix+' AND kind=? AND id=?'));
  }
  const pending=new Map();
  const token='/'+randomUUID();
  const server=createServer({requestTimeout:2500,headersTimeout:2000},async(req,res)=>{
    try{
      if(req.method!=='POST'||req.url!==token||req.headers.origin||req.headers['content-type']!=='application/x-www-form-urlencoded')throw Error();
      let body='';
      for await(const chunk of req){
        if(body.length+chunk.length>8192)throw Error();
        body+=chunk;
      }
      const entry=pending.get(new URLSearchParams(body).get('data'));
      if(!entry)throw Error();
      const {city,key,value}=entry;
      const rows=byTag.get(city.level).all(city.id,key,value);
      res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});
      res.end(JSON.stringify(overpass(city,rows)));
    }catch{res.writeHead(400);res.end()}
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  server.unref();
  return {
    endpoint:'http://127.0.0.1:'+server.address().port+token,
    city(name){
      const key=normalize(alias.get(name)??name);
      const municipal=geo.get(7);
      return municipal.has(key)?municipal.get(key):geo.get(4).get(key);
    },
    find(city,name,limit){
      return byName.get(city.level).all(normalize(name).replace(/\s+/gu,''),city.id,limit).map(element);
    },
    lookup(city,kind,id){
      const row=byId.get(city.level).get(city.id,kind,id);
      if(row)return element(row);
    },
    async query(ql,entry,read){
      const active=pending.get(ql)??{...entry,count:0};
      pending.set(ql,active);
      active.count++;
      try{return await read()}finally{if(!--active.count)pending.delete(ql)}
    },
    close(){server.close();server.closeAllConnections();db.close()}
  };
}
