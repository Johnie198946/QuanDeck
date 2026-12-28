import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {tools,reportedMissing,locateTool,toolRequest} from './app/agent-tool-library.mjs';
import {tripMcpUrl,hasTripFlights} from './app/trip-mcp.mjs';

const flight={name:'search_flights',inputSchema:{type:'object'}};
test('Trip is one fixed remote catalogue item with native confirmation and a non-mutating retest',async()=>{
  const entries=tools.filter(t=>t.id==='trip-mcp');
  assert.equal(entries.length,1);
  const [tripMcp]=entries;
  assert.equal(tripMcp.remote,true);
  assert.equal(await locateTool(tripMcp),null);
  for(const provider of ['codex','claude','hermes','dsh','workbuddy','antigravity']){
    const id=randomUUID();
    const install=toolRequest(tripMcp,'install',id,provider);
    const check=toolRequest(tripMcp,'test',id,provider);
    for(const text of [install,check]){
      assert.ok(text.includes(tripMcpUrl));
      assert.ok(text.includes('QD_TOOL_'+id+' OK HOTELS+FLIGHTS'));
      assert.match(text,/不查票、不下单/);
      assert.doesNotMatch(text,/npm install|npx |Bearer /);
    }
    if(provider==='codex')assert.match(install,/codex mcp add trip --url https:\/\/ext-agent-api.trip.com\/mcp/);
    if(provider==='claude')assert.match(install,/claude mcp add --transport http --scope user trip/);
    assert.doesNotMatch(check,/mcp add|用户已确认/);
    assert.match(check,/不安装，不改动配置/);
    assert.match(check,/仅机票时把最后一个字段换成 FLIGHTS/);
    assert.ok(check.includes('QD_TOOL_'+id+' PAUSED'));
  }
});

test('Trip suggestions require evidence of a missing registration, not a missing flight or a service incident',()=>{
  for(const s of ['Trip.com MCP 未接入','未安装「Trip MCP」','当前 Agent 未配置 Trip.com MCP',
    'missing Trip MCP','trip-mcp-server is not installed','MCP server trip not found',
    '缺少工具：Trip.com MCP','Trip.com MCP is not configured','没有连接 Trip.com 的 MCP',
    "No MCP server named 'trip'","unknown MCP server 'trip'"]){
    assert.equal(reportedMissing(s)?.id,'trip-mcp',s);
  }
  for(const s of ['请查一下机票','Trip.com 网站找不到航班','Trip.com MCP 没有航班',
    'Trip.com MCP 服务暂停，找不到 search_flights','Trip.com MCP 未开放航班查询',
    'Trip.com MCP is unavailable','HTTP 403: Trip MCP not found','Trip.com MCP 未授权',
    '如果未配置 Trip.com MCP，请提醒我','Trip.com MCP 未配置？','missing another-trip-mcp',
    'permission denied: trip-mcp-server','search_flights not found','Trip.com MCP tools/list 为空',
    'mcp__trip__search_flights not found','Trip.com MCP 未配置权限',"No MCP server named 'trip-extra'",
    'Trip.com MCP 未接入，网络超时','https://example.org/Trip.com MCP not found','缺少 trip.com 的报价']){
    assert.equal(reportedMissing(s),undefined,s);
  }
});

test('only the official Trip server or the Trip.com app on the source account can verify a Codex connection',()=>{
  const service={httpOrigin:'https://ext-agent-api.trip.com',runtimeStatus:'connected',tools:{search_flights:flight}};
  assert.ok(hasTripFlights(service));
  assert.ok(hasTripFlights({...service,httpOrigin:'https://fly.trip.com'}));
  const app={name:'codex_apps',tools:{trip:{name:'app_69c4d4163c8c819183a9bdcf6d2ac262__search_flights'}}};
  assert.ok(hasTripFlights(app));
  for(const changes of [{name:'trip',httpOrigin:'https://other.example'},{runtimeStatus:'authenticationRequired'},
    {runtimeStatus:'failed'},{toolsError:'failure'},{tools:{}},{httpOrigin:'https://trip.com.example.org'}])
    assert.equal(hasTripFlights({...service,...changes}),false);
  assert.equal(hasTripFlights({...app,name:'unrelated'}),false);
});
