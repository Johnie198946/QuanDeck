// Fixed session defaults. Never accept an endpoint, headers or credentials
// from a note, a model reply, a renderer request or a shared conversation.
export const placeService='https://www.t-react.com/quandeck/v1/travel/mcp';
export const advisorService='https://docs.terra.tripadvisor.com/mcp';
const services=[['quandeck_places',placeService],['quandeck_tripadvisor',advisorService]];

export function travelServers(){
  return Object.fromEntries(services.map(([name,url])=>[name,{type:'http',url}]));
}

export function acpTravelServers(){
  return services.map(([name,url])=>({type:'http',name,url,headers:[]}));
}

// Codex merges nested fields, including any headers on a conflicting name.
// Preserve that whole entry, even if disabled, instead of changing its URL.
export function codexTravelServers(existing){
  return Object.fromEntries(services.filter(([name])=>!Object.hasOwn(existing??{},name))
    .map(([name,url])=>['mcp_servers.'+name,{url,required:false,startup_timeout_sec:2}]));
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
  return id==='tripadvisor-mcp'&&server.httpOrigin===new URL(advisorService).origin&&
    named(tools,'list-endpoints','title')&&named(tools,'get-endpoint','path','method')&&
    named(tools,'execute-request','harRequest');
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
