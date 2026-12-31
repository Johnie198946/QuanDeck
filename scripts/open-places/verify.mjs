// Opt-in integration check against the real installed stdio service.
// No model, cloud, system credentials, external image or business API involved.
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {dirname} from 'node:path';
import {openPlaceCommand} from '../../desktop/app/travel-open-config.mjs';
import {matchesTravelServer} from '../../desktop/app/travel-mcp.mjs';

export async function verify(config,checkData=false){
  assert.ok(config,'Install the local OpenStreetMap service first');
  const cwd=dirname(config.command);
  const child=spawn(config.command,config.args,{cwd,stdio:['pipe','pipe','ignore'],env:{
    HOME:cwd,PATH:cwd,LANG:'en_US.UTF-8',DO_NOT_TRACK:'1',
    ...process.platform==='win32'&&{SystemRoot:process.env.SystemRoot}
  }});
  const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();
  const start=performance.now();
  let id=0;
  function send(method,params,rpc=true){
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',...rpc&&{id:++id},method,params})+'\n');
  }
  async function call(method,params,invalid=false){
    send(method,params);
    for(;;){
      const line=await lines.next();
      assert(!line.done,'MCP disconnected');
      const obj=JSON.parse(line.value);
      if(!Object.hasOwn(obj,'id'))continue;
      assert.equal(obj.id,id);
      assert.equal(obj.jsonrpc,'2.0');
      if(invalid){
        assert(obj.error?.code===-32602||obj.result?.isError);
        return;
      }
      assert(!obj.error&&!obj.result?.isError,method+' rejected');
      return obj.result;
    }
  }
  async function read(name,args){
    const result=await call('tools/call',{name,arguments:args});
    const data=result.structuredContent;
    assert.match(data.credit,/© OpenStreetMap contributors/);
    assert.equal(data.license,'https://www.openstreetmap.org/copyright');
    assert.equal(data.status,'ok');
    assert.ok(data.items.length>=1&&data.items.length<=(args.limit??6));
    for(const x of data.items){
      assert.equal(x.source,'https://www.openstreetmap.org/'+x.type+'/'+x.id);
      assert(x.tags.name&&Number.isFinite(x.lat)&&Number.isFinite(x.lon));
    }
    return data;
  }
  const timeout=setTimeout(()=>child.kill(),15000);
  try{
    const version='2025-06-18';
    const ready=await call('initialize',{protocolVersion:version,capabilities:{},clientInfo:{name:'integration',version:'1'}});
    assert.equal(ready.protocolVersion,version);
    assert.equal(ready.serverInfo.name,'quandeck-open-places');
    send('notifications/initialized',{},false);
    const {tools}=await call('tools/list',{});
    assert(matchesTravelServer('openstreetmap-mcp',{name:'quandeck_open_places',tools}));
    assert.equal(tools.length,3);
    assert(tools.every(t=>t.annotations?.readOnlyHint===true&&!t.annotations.destructiveHint));
    const readyMs=Math.round(performance.now()-start);
    if(!checkData)return {readyMs};
    const area='京都';
    const first=await read('search_open_places',{area,topic:'all',limit:4});
    assert.equal(first.city,'京都市');
    const next=await read('search_open_places',{area,topic:'all',limit:4,offset:4});
    assert.equal(new Set([...first.items,...next.items].map(x=>x.source)).size,8);
    for(const [topic,key,tag] of [
      ['bar','amenity','bar'],['mall','shop','mall'],['gift','shop','gift'],
      ['department','shop','department_store'],['amusement','tourism','theme_park'],
      ['cafe','amenity','cafe'],['park','leisure','park']
    ]){
      const hits=await read('search_open_places',{area:topic==='mall'?'大阪':area,topic,limit:3});
      assert(hits.items.every(p=>p.tags[key]===tag),topic);
    }
    const parks=await read('search_open_places',{area:'东京',topic:'amusement',limit:3});
    assert.equal(parks.items.length,3);
    assert(parks.items.every(i=>i.tags.tourism==='theme_park'&&i.tags.wikidata!=='Q10854719'));
    const osaka=await read('search_open_places',{area:'大阪',topic:'amusement',limit:12});
    assert(osaka.items.every(i=>i.type!=='way'||i.id!==1354154264));
    const park=osaka.items.find(i=>i.type==='relation'&&i.id===5695002);
    assert.equal(park?.tags.wikidata,'Q1375103');
    assert(park.lat>34.65&&park.lat<34.68&&park.lon>135.42&&park.lon<135.45);
    const parkByName=await read('find_open_place',{area:'大阪',name:park.tags.name});
    assert(parkByName.items.some(i=>i.source===park.source));
    const parkByID=await read('lookup_open_place',{area:'大阪',type:'relation',id:park.id});
    assert.deepEqual(parkByID.items,[park]);
    const street=await read('find_open_place',{area,name:'新京極通'});
    assert.equal(street.items.filter(i=>i.tags.wikidata==='Q11501300').length,1);
    const merged=[...first.items,...next.items];
    assert.equal(merged.filter(i=>i.tags.wikidata==='Q11501300').length,1);
    for(const row of merged)if(row.photo){
      assert.equal(row.photo.caption,row.tags.name);
      assert(row.photo.credit&&row.photo.page.startsWith('https://')&&row.photo.url.startsWith('https://'));
    }
    const temple=await read('find_open_place',{area,name:'Kiyomizu-dera'});
    const match=temple.items.find(r=>r.tags.name==='清水寺');
    assert(match);
    const local=await read('find_open_place',{area,name:'清水寺'});
    assert(local.items.some(r=>r.source===match.source));
    const exact=await read('lookup_open_place',{area,type:match.type,id:match.id});
    assert.deepEqual(exact.items,[match]);
    const chain=await read('find_open_place',{area,name:'スターバックス',limit:8});
    assert(new Set(chain.items.map(x=>x.source)).size>1);
    for(const [name,args,status] of [
      ['lookup_open_place',{area:'东京',type:'node',id:1177156758},'empty'],
      ['find_open_place',{area:'东京',name:'NHKスタジオパーク'},'empty'],
      ['lookup_open_place',{area:'大阪',type:'way',id:1354154264},'empty'],
      ['find_open_place',{area:'大阪',name:'e METRO MOBILITY TOWN'},'empty'],
      ['lookup_open_place',{area:'札幌',type:match.type,id:match.id},'empty'],
      ['find_open_place',{area,name:'合成验收不存在的地点名'},'empty'],
      ['search_open_places',{area:'Paris',topic:'dining'},'outside']
    ])assert.equal((await call('tools/call',{name,arguments:args})).structuredContent.status,status);
    for(const args of [{area,topic:'all',limit:500},{area:'https://example.org',topic:'food'},
      {area,topic:'dining',sql:'SELECT 1'},{area,topic:'all',offset:-1}]){
      await call('tools/call',{name:'search_open_places',arguments:args},true);
    }
    await call('tools/call',{name:'find_open_place',arguments:{area,name:'https://example.org'}},true);
    console.log(JSON.stringify({readyMs,elapsedMs:Math.round(performance.now()-start),calls:id,
      tools:tools.map(t=>t.name),timestamp:exact.timestamp,verified:match.source,
      park:park.source,chainBranches:chain.items.length,uniqueStreet:street.items.length,firstTwoPagesWithPhoto:merged.filter(x=>x.photo).length,credit:first.credit,license:first.license}));
  }finally{
    clearTimeout(timeout);
    child.stdin.end();
    if(child.exitCode===null&&child.signalCode===null){
      const exited=once(child,'exit');
      child.kill();
      await exited;
    }
  }
}

if(process.argv[1]===fileURLToPath(import.meta.url))await verify(openPlaceCommand(),true);
