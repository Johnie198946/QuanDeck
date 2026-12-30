import test from 'node:test';
import assert from 'node:assert/strict';
import {publicMenu} from '../scripts/build-travel-mcp.mjs';
import menu from '../online/travel_mcp_menu.json' with {type:'json'};
import {createOnlineClient} from './app/online-client.mjs';
import {travelServers,placeService,advisorService} from './app/travel-mcp.mjs';
import {openCodexThread} from '../scripts/runtime/codex-approval-mode.mjs';
import {initializeAcp,openAcpSession} from '../scripts/runtime/acp.mjs';

test('the public menu stays in sync with client areas, labels and integrity pins',()=>{
  assert.deepEqual(publicMenu(),menu);
  assert(menu.areas.includes('京都')&&menu.topics.includes('food'));
  assert.equal(menu.listings.keys.length,4);
  assert.equal(new Set(menu.areas).size,menu.areas.length);
  assert.equal(new Set(menu.topics).size,menu.topics.length);
});

test('configuring one user session preserves a conflicting name, source tools and the selected review model',async()=>{
  const registry={quandeck_places:{enabled:false},foreign:{url:'https://local.example'}};
  for(const mode of ['normal','collision','unavailable']){
    const calls=[];
    const rpc={async call(method,params){
      if(method==='config/read'){
        if(mode==='unavailable')throw Error('old adapter');
        return {config:{mcp_servers:mode==='normal'?{}:registry}};
      }
      calls.push([method,params]);
      return {approvalPolicy:'on-request',approvalsReviewer:'user',sandbox:{type:'workspaceWrite'}};
    }};
    await openCodexThread(rpc,'thread/resume',{cwd:'fixture',threadId:'test',config:{'features.test':true}},'manual');
    const [[method,params]]=calls;
    assert.equal(method,'thread/resume');
    assert.equal(params.config['features.test'],true);
    assert.equal(params.sandbox,'workspace-write');
    assert.equal(params.approvalPolicy,'on-request');
    assert(!('mcp_servers' in params.config));
    assert(!('mcp_servers.foreign' in params.config));
    assert.equal(params.config['mcp_servers.quandeck_places']?.url,mode==='normal'?placeService:undefined);
    assert.equal(params.config['mcp_servers.quandeck_tripadvisor']?.url,mode==='unavailable'?undefined:advisorService);
  }
  assert.deepEqual(registry.quandeck_places,{enabled:false});
});

test('ACP advertises HTTP before an Agent receives the two anonymous defaults. No tools enter connectivity tests',async()=>{
  for(const supported of [true,false]){
    const rpc={async call(method,params){
      if(method==='initialize')return {protocolVersion:1,agentInfo:{name:'hermes-agent'},
        agentCapabilities:{loadSession:true,mcpCapabilities:{http:supported}}};
      this.params=params;
      return {sessionId:'session'};
    }};
    const target={projectPath:'test',tool:'hermes'};
    await initializeAcp(rpc,target.tool);
    for(const id of [undefined,'session']){
      await openAcpSession(rpc,target,id);
      assert.deepEqual(rpc.params.mcpServers,supported?Object.entries(travelServers()).map(([name,item])=>({name,...item,headers:[]})):[]);
    }
    await openAcpSession(rpc,target,undefined,undefined,true);
    assert.deepEqual(rpc.params.mcpServers,[]);
  }
});

test('a malformed, unrelated or failed RPC cannot become a page or start a fallback search',async()=>{
  const key='e'.repeat(64);
  let sent=0,mutation;
  const api=createOnlineClient({async fetcher(url,init){
    sent++;
    assert.equal(url,placeService);
    const {id}=JSON.parse(init.body);
    const wire={id,jsonrpc:'2.0',result:{resultType:'complete',isError:false,content:[],structuredContent:{items:[]}}};
    mutation(wire);
    return Response.json(wire);
  }}).travelCatalog();
  for(const keys of [[],['private'],[key,key],Array(5).fill(key),[{},key]])
    await assert.rejects(api.search(keys));
  for(const page of [-1,32,true,0.5])await assert.rejects(api.search([key],undefined,page));
  assert.equal(sent,0);
  for(const change of [r=>r.id='another',r=>r.jsonrpc='1.0',r=>r.error={},r=>r.result.isError=true,
    r=>r.result.resultType='task',r=>r.result.content=null,r=>r.result.structuredContent.local=true,
    r=>r.result.structuredContent.items=['bad'],r=>r.result.structuredContent.items=Array(7).fill({}),
    r=>r.result.structuredContent.mapVenues='bad']){
    const before=sent;
    mutation=change;
    await assert.rejects(api.search([key]),/有效结果/);
    assert.equal(sent,before+1);
  }
});
