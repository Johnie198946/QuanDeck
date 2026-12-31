import {openPlaceCommand} from './travel-open-config.mjs';

// Fixed session defaults. Never accept an endpoint, headers or credentials
// from a note, a model reply, a renderer request or a shared conversation.
export const placeService='https://www.t-react.com/quandeck/v1/travel/mcp';
export const googleService='https://mapstools.googleapis.com/mcp';
const local='quandeck_open_places',cloud='quandeck_places',google='quandeck_google_maps';
export function travelServers(){
  const launch=openPlaceCommand();
  return {[cloud]:{type:'http',url:placeService},...launch&&{[local]:{type:'stdio',...launch}}};
}

export function acpTravelServers(http=true){
  const launch=openPlaceCommand();
  return [...http?[{type:'http',name:cloud,url:placeService,headers:[]}]:[],
    ...launch?[{name:local,...launch,env:[]}]:[]];
}

// Never merge headers into a conflicting server. Google requires a secure
// reference supplied by its owner. No unauthenticated handshake on startup.
export function codexTravelServers(existing){
  const launch=openPlaceCommand(),out={};
  function add(name,config){
    if(!Object.hasOwn(existing??{},name))out['mcp_servers.'+name]={...config,required:false,startup_timeout_sec:2};
  }
  add(cloud,{url:placeService});
  if(launch)add(local,launch);
  if(Object.hasOwn(process.env,'QUANDECK_GOOGLE_MAPS_MCP_KEY'))add(google,{
    url:googleService,env_http_headers:{'X-Goog-Api-Key':'QUANDECK_GOOGLE_MAPS_MCP_KEY'}
  });
  return out;
}

const named=(tools,name,...fields)=>tools.some(t=>t?.name===name&&t.inputSchema?.type==='object'&&
  fields.every(field=>Object.hasOwn(t.inputSchema.properties??{},field)));
export function matchesTravelServer(id,server){
  if(!server||server.toolsError||server.runtimeStatus&&server.runtimeStatus!=='connected')return false;
  const tools=Object.values(server.tools??{});
  if(id==='quandeck-places-mcp'){
    return server.httpOrigin===new URL(placeService).origin&&
      named(tools,'search_places','area','topics')&&named(tools,'read_place_page','keys');
  }
  if(id==='openstreetmap-mcp')return server.name===local&&!server.httpOrigin&&
    named(tools,'search_open_places','area','topic')&&named(tools,'find_open_place','area','name')&&
    named(tools,'lookup_open_place','area','type','id');
  return id==='google-maps-mcp'&&server.httpOrigin===new URL(googleService).origin&&
    named(tools,'search_places','text_query','page_size');
}

const version='2026-07-28', method='tools/call', name='read_place_page';
export const placeHeaders=Object.freeze({
  Accept:'application/json, text/event-stream',
  'MCP-Protocol-Version':version,'Mcp-Method':method,'Mcp-Name':name,
});
export function placeRequest(id,args){
  return {jsonrpc:'2.0',id,method,params:{name,arguments:args,_meta:{
    'io.modelcontextprotocol/protocolVersion':version,
    'io.modelcontextprotocol/clientCapabilities':{},
    'io.modelcontextprotocol/clientInfo':{name:'quandeck',version:'1'},
  }}};
}
export function placeResult(reply,id,count){
  const result=reply?.result,data=result?.structuredContent;
  if(reply?.jsonrpc!=='2.0'||reply.id!==id||Object.hasOwn(reply,'error')||
    result?.resultType!=='complete'||result.isError!==false||!Array.isArray(result.content)||
    !Array.isArray(data?.items)||data.items.length>count*6||
    data.items.some(row=>!row||typeof row!=='object'||Array.isArray(row))||
    Object.keys(data).some(k=>k!=='items'&&k!=='mapVenues')||
    Object.hasOwn(data,'mapVenues')&&!Array.isArray(data.mapVenues))return;
  return data;
}
