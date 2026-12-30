import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {createOnlineClient} from './app/online-client.mjs';
import {encryptMaterial,openMaterial,maxBytes} from './app/online-materials.mjs';
import {keyId} from './app/secure-envelope.mjs';

const subject='a'.repeat(64), other='b'.repeat(64);
const marker='private document / 测试文件 918032';
const bytes=Buffer.from(marker);
const project='Sample project';
const name='demo-report.txt';
const login={op:'login',phone:'13800000000',code:'000000'};
const send={op:'upload',projectId:'demo'};
const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
const terms={title:'Sample terms',version:'1',sections:[{title:'Terms',clauses:['Test only']}]};
const token=randomBytes(32).toString('base64url');
const placeReply=(body,items,status=200)=>response({jsonrpc:'2.0',id:JSON.parse(body).id,
  result:{resultType:'complete',isError:false,content:[],structuredContent:{items}}},status);

test('the venue catalogue sends no credentials before, during or after an account session',async()=>{
  const calls=[],keys=['e'.repeat(64)],items=[{key:keys[0],name:'古城公园'}];
  let status=200;
  const client=createOnlineClient({async fetcher(url,options){
    const {pathname}=new URL(url);
    if(pathname.endsWith('/phone/login'))return response({success:true,access_token:token});
    if(pathname.endsWith('/session')){
      assert.equal(options.headers.Authorization,'Bearer '+token);
      return response({subject,transactions:false,maxBytes});
    }
    calls.push({pathname,options});
    return pathname.endsWith('/cards')?response({saved:1},status):placeReply(options.body,[],status);
  }});
  const read=async()=>{
    const api=client.travelCatalog();
    assert.deepEqual(await api.search(keys),{items:[]});
    assert.deepEqual(await api.publish(items),{saved:1});
  };
  assert.equal(calls.length,0);
  await assert.rejects(client.command({op:'list'}),/登录/);
  await read();
  assert.equal((await client.command(login)).signedIn,true);
  await read();
  // A renderer command cannot upload arbitrary objects, even after login.
  await assert.rejects(client.command({op:'travel/cards',items}));
  for(status of [401,428,429]){
    await assert.rejects(client.travelCatalog().publish(items),{status});
    assert.equal((await client.command({op:'status'})).signedIn,true);
  }
  status=200;
  await client.command({op:'logout'});
  await read();
  assert.equal((await client.command({op:'status'})).signedIn,false);
  assert.equal(calls.length,9);
  for(const {pathname,options} of calls){
    assert.ok(['/quandeck/v1/travel/mcp','/quandeck/v1/travel/cards'].includes(pathname));
    const mcp=pathname.endsWith('/mcp');
    assert.deepEqual(options.headers,mcp?{Accept:'application/json, text/event-stream','Content-Type':'application/json',
      'MCP-Protocol-Version':'2026-07-28','Mcp-Method':'tools/call','Mcp-Name':'read_place_page'}:
      {Accept:'application/json','Content-Type':'application/json'});
    assert.equal(options.credentials,'omit');
    assert.equal(options.referrerPolicy,'no-referrer');
    assert.equal(options.redirect,'error');
    assert.equal(options.cache,'no-store');
    assert.equal(options.method,'POST');
    const wire=JSON.parse(options.body);
    if(mcp){
      assert.equal(wire.jsonrpc,'2.0');
      assert.equal(wire.method,'tools/call');
      assert.equal(wire.params.name,'read_place_page');
      assert.equal(wire.params._meta['io.modelcontextprotocol/protocolVersion'],'2026-07-28');
      assert.deepEqual(wire.params.arguments,{keys});
    }else assert.deepEqual(wire,{items});
  }
});

test('logout invalidates outstanding catalogue requests and captured publishers, then a new guest can read',async()=>{
  let count=0;
  const client=createOnlineClient({async fetcher(url,{signal,body}){
    if(++count===1)await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
    return placeReply(body,[]);
  }});
  const first=client.travelCatalog(),keys=['e'.repeat(64)];
  const pending=first.search(keys);
  client.logout();
  await assert.rejects(pending,/登录已结束/);
  await assert.rejects(first.publish([]),/登录已结束/);
  assert.equal(count,1);
  assert.deepEqual(await client.travelCatalog().search(keys),{items:[]});
  assert.equal(count,2);
});

test('material encryption binds owner, identity, revision, header and bytes',()=>{
  const master=randomBytes(32);
  const sealed=encryptMaterial(master,subject,{name,project,bytes});
  const second=encryptMaterial(master,subject,{name,project,bytes:Buffer.alloc(bytes.length)},sealed.id);
  const opened=openMaterial(master,subject,sealed,true);
  assert.equal(opened.name,name);
  assert.equal(opened.project,project);
  assert.deepEqual(opened.bytes,bytes);
  assert.ok(!JSON.stringify(sealed).includes(name));
  assert.throws(()=>openMaterial(master,other,sealed,true));
  assert.throws(()=>openMaterial(randomBytes(32),subject,sealed));
  for(const change of [{header:second.header},{payload:second.payload},{size:0},{revision:2},{id:'1'.repeat(32)},
    {payload:sealed.payload+'!'},{keyId:'b'.repeat(32)}]) {
    assert.throws(()=>openMaterial(master,subject,{...sealed,...change},true));
  }
  assert.throws(()=>encryptMaterial(master,subject,{name:'../a.txt',project,bytes}));
  assert.throws(()=>encryptMaterial(master,subject,{name:'auth.json',project,bytes}));
});

async function harness(t){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'qd-online-'));
  const settings={
    root,selected:path.join(root,name),destination:path.join(root,'copy.txt'),requests:[],saved:[],items:[],
    account:subject,opened:[],consent:true,failAck:false,allowBackup:true,confirm:1,requestAgreement:false,
    async issue(url,options){
      const {pathname,origin}=new URL(url);
      assert.equal(origin,'https://www.t-react.com');
      assert.equal(options.redirect,'error');
      assert.equal(options.credentials,'omit');
      const body=options.body && JSON.parse(options.body);
      this.requests.push({pathname,body,method:options.method});
      if(pathname.startsWith('/api/v1/auth/')){
        assert.equal(options.headers.Authorization,undefined);
        return response({success:true,access_token:token});
      }
      if(pathname==='/api/v1/legal/agreement')return response(terms);
      assert.equal(options.headers.Authorization,'Bearer '+token);
      if(pathname.endsWith('agreement-acceptance')){
        assert.equal(body.agreement_version,'1'); this.requestAgreement=false;
        return response({accepted:true});
      }
      if(this.expired)return response({},401);
      if(this.requestAgreement)return response({},428);
      if(pathname.endsWith('/session'))return response({subject:this.account,transactions:false,maxBytes});
      if(pathname.endsWith('/inspiration'))return response({source:'knowledge',items:[{title:'Sample',excerpt:'Text',question:'Question?'}]});
      if(pathname.endsWith('/booking/preview'))return response({transactions:false,mode:'search_only',url:this.url});
      if(pathname.endsWith('/materials'))return response({items:this.items.map(({payload,...row})=>row)});
      const id=pathname.split('/').at(-1), row=this.items.find(item=>item.id===id);
      if(options.method==='PUT'){
        const base=Number(JSON.parse(options.headers['If-Match']));
        this.saved.push(body);
        if(row?.header===body.header)return response(row);
        if((row?.revision??0)!==base)return response({},409);
        const stored={id,...body,size:Buffer.from(body.payload,'base64').length-32,revision:base+1};
        this.items=this.items.filter(item=>item.id!==id).concat(stored);
        if(this.failAck){this.failAck=false;throw TypeError('lost reply');}
        return response(stored);
      }
      if(options.method==='DELETE'){
        assert.equal(options.headers['If-Match'],'"'+row.revision+'"');
        this.items=this.items.filter(item=>item.id!==id);
        return response({deleted:true,revision:row.revision+1});
      }
      if(row)return response(row);
      return response({},404);
    },
  };
  await fs.writeFile(settings.selected,bytes);
  t.after(()=>fs.rm(root,{recursive:true,force:true,maxRetries:4}));
  const client=()=>createOnlineClient({
    fetcher:(...args)=>settings.issue(...args),
    dialogs:{
      showOpenDialog:async()=>({filePaths:[settings.selected]}),
      showSaveDialog:async()=>({filePath:settings.destination}),
      showMessageBox:async()=>({response:settings.confirm}),
    },
    devices:{
      generate:async()=>randomBytes(32),
      exportKey:async(owner,key)=>{
        if(!settings.allowBackup)return false;
        settings.recovery={owner,key:Buffer.from(key)}; return true;
      },
      unlock:async(owner,id)=>{
        if(settings.recovery.owner!==owner||keyId(settings.recovery.key)!==id)throw Error('wrong account');
        return Buffer.from(settings.recovery.key);
      },
    },
    project:async id=>{assert.equal(id,'demo');return {name:project,root};},
    openExternal:async target=>settings.opened.push(target),
  }).command;
  return {settings,client,command:client()};
}

test('private material list uses only an encrypted index, originals require a versioned authenticated read',async t=>{
  const {settings:s,command,client}=await harness(t);
  await command(login);
  const labels='京都 纸样小径';
  const docs=[
    ['places.json',Buffer.from(JSON.stringify({places:[{name:'样本花园',region:'测试府',门票:0,需要预约:false}]})),'text','样本花园'],
    ['travel.csv',Buffer.from('地点,描述\n样本市,小径'),'text','样本市'],
    ['mock.jpg',Buffer.from([255,216,255,224,34,255,217]),'image'],
    ['mock.mp4',Buffer.from('\0\0\0\x14ftypisom0000'),'video'],
  ];
  for(const [n,data] of docs){
    s.selected=path.join(s.root,n);
    await fs.writeFile(s.selected,data);
    await command({...send,labels});
  }
  const b=client();
  await b(login);
  const start=s.requests.length;
  const {files}=await b({op:'list'});
  assert.equal(files.length,4);
  assert.equal(s.requests.length,start+1);
  assert.equal(s.requests.at(-1).pathname,'/quandeck/v1/materials');
  assert.ok(files.every(f=>f.labels===labels&&!('bytes' in f)&&!('payload' in f)));
  assert.doesNotMatch(JSON.stringify(s.requests),/京都|纸样小径|样本花园|样本市|mock.mp4|places.json/);
  for(const [n,data,type,snippet] of docs){
    const row=files.find(f=>f.name===n);
    if(snippet)assert.ok(row.snippet.includes(snippet));
    else assert.equal(row.snippet,undefined);
    if(n==='places.json'){
      assert.ok(row.snippet.includes('门票 0'));
      assert.ok(row.snippet.includes('需要预约 false'));
    }
    const version={op:'readMaterial',id:row.id,revision:row.revision};
    const {material}=await b(version);
    assert.equal(material.type,type);
    if(type==='text')assert.equal(material.text,data.toString());
    else assert.deepEqual(Buffer.from(material.src.split(',')[1],'base64'),data);
    assert.equal(s.requests.at(-1).method,'GET');
    await assert.rejects(b({...version,revision:999}),/版本已变化/);
  }
  const first=files[0];
  const read={op:'readMaterial',id:first.id,revision:first.revision};
  await command({...send,id:first.id,revision:first.revision});
  await assert.rejects(b(read),/版本已变化/);
  await b({op:'logout'});
  await assert.rejects(b(read),/重新登录/);
  assert.equal(s.requests.some(r=>r.pathname.includes('/travel/')),false);
});

test('bounded private snippets and unsupported media preserve the actual encrypted bytes',async t=>{
  const master=randomBytes(32);
  const bytes=Buffer.from(('展览🌳\\\n京都\t文字 ').repeat(7000));
  const labels='资料'.repeat(48);
  const record=encryptMaterial(master,subject,{name:'index.md',project,bytes,labels});
  assert.ok(Buffer.from(record.header,'base64').length<=4128);
  const result=openMaterial(master,subject,record,true);
  assert.deepEqual(result.bytes,bytes);
  assert.equal(result.labels,labels);
  assert.ok(result.snippet.length>50&&result.snippet.length<=1401&&result.snippet.includes('京都'));
  const {settings:s,command}=await harness(t);
  await command(login);
  s.selected=path.join(s.root,'fake.png');
  await fs.writeFile(s.selected,'<svg onload="unexpected"></svg>');
  await assert.rejects(command({...send,labels:'X'.repeat(1000)}),/标签/);
  await command(send);
  const [file]=(await command({op:'list'})).files;
  await assert.rejects(command({...file,op:'readMaterial'}),/预览/);
});

test('lost acknowledgement retries exactly once, independent device restores, CAS protects writes and deletes',async t=>{
  const {settings:s,command,client}=await harness(t);
  assert.equal((await command({op:'status'})).signedIn,false);
  assert.equal(s.requests.length,0);
  assert.equal((await command(login)).signedIn,true);
  s.failAck=true;
  await command(send);
  assert.equal(s.items.length,1);
  assert.equal(s.saved.length,2);
  assert.deepEqual(s.saved[0],s.saved[1]);
  for(const hidden of [name,project,s.root,marker,s.recovery.key.toString('base64')])assert.ok(!JSON.stringify(s.saved).includes(hidden));
  const {files:[v1]}=await command({op:'list'});
  const next=client();
  await next(login);
  assert.deepEqual((await next({op:'list'})).files,[v1]);
  const request={op:'download',projectId:'demo',id:v1.id,revision:1};
  await next(request);
  assert.deepEqual(await fs.readFile(s.destination),bytes);
  await assert.rejects(next(request),/已存在/);
  await command({...send,id:v1.id,revision:1});
  await assert.rejects(next({...send,id:v1.id,revision:1}),/已变化/);
  await assert.rejects(next(request),/已变化/);
  assert.equal((await next({op:'list'})).files[0].revision,2);
  s.confirm=0;
  assert.equal((await next({op:'remove',id:v1.id,revision:2})).canceled,true);
  s.confirm=1;
  await next({op:'remove',id:v1.id,revision:2});
  assert.equal(s.items.length,0);
  assert.deepEqual(await fs.readFile(s.selected),bytes);
  await next({op:'logout'});
  await assert.rejects(next({op:'list'}),/重新登录/);
});

test('no preflight upload, no recovery file upload, no path supplied by renderer, no modified download',async t=>{
  const {settings:s,command}=await harness(t);
  await command(login);
  s.allowBackup=false;
  assert.ok((await command(send)).canceled);
  assert.equal(s.saved.length,0);
  s.allowBackup=true;
  for(const blocked of ['hidden.qdkey','credentials.json','service.pem','.env.txt','photo.png.exe','CON.txt']) {
    s.selected=path.join(s.root,blocked);
    await assert.rejects(command(send),/请选择/);
  }
  s.selected=path.join(s.root,name);
  await fs.writeFile(s.selected,JSON.stringify({format:'quandeck.recovery.v1'}));
  await assert.rejects(command(send),/请选择/);
  assert.equal(s.saved.length,0);
  await fs.writeFile(s.selected,bytes);
  await command({...send,filePath:'arbitrary path'});
  const row=s.items[0],previous=row.payload;
  row.payload=row.payload.slice(0,22)+'A!'+row.payload.slice(24);
  const read={op:'download',projectId:'demo',id:row.id,revision:1};
  await assert.rejects(command(read),/校验/);
  await assert.rejects(fs.stat(s.destination));
  row.payload=previous;
  s.destination=path.join(s.root,'..','outside-'+row.id+'.txt');
  await assert.rejects(command(read),/请选择/);
});

test('sign-in and agreement are explicit, expiry clears the session and booking permits only user-opened search',async t=>{
  const {settings:s,command}=await harness(t);
  s.requestAgreement=true;
  const account=await command(login);
  assert.ok(account.agreementRequired && !account.signedIn);
  assert.ok(!JSON.stringify(account).includes(token));
  assert.deepEqual((await command({op:'terms'})).terms,terms);
  await assert.rejects(command({op:'accept',version:'1'}));
  assert.ok(!s.requests.some(r=>r.pathname.endsWith('agreement-acceptance')));
  assert.equal((await command({op:'accept',version:'1',consent:true})).signedIn,true);
  const search={op:'inspiration',query:'example',filePath:'ignore'};
  assert.equal((await command(search)).cards[0].title,'Sample');
  assert.deepEqual(s.requests.at(-1).body,{query:'example'});
  const trip={op:'preview',kind:'flight',from:'HKG',to:'LHR',date:'2027-04-20',card:'omit'};
  for(const url of ['http://www.google.com/travel/flights?q=abc','https://example.org/travel/flights?q=abc','https://www.google.com/pay?q=abc']){
    s.url=url; await assert.rejects(command(trip));
  }
  s.url='https://www.google.com/travel/flights?q=example';
  const result=await command(trip);
  assert.equal(s.opened.length,0);
  assert.ok(!('card' in s.requests.at(-1).body));
  await command({op:'openPreview',ref:result.preview.ref});
  assert.deepEqual(s.opened,[s.url]);
  await assert.rejects(command({op:'openPreview',ref:result.preview.ref}));
  s.expired=true;
  await assert.rejects(command(search),/登录/);
  assert.equal((await command({op:'status'})).signedIn,false);
});

test('public searches never fall back to bundled results after failure, cancellation, logout or refusal',async()=>{
  const keys=['d'.repeat(64)];
  let sends=0,mode='slow';
  const client=createOnlineClient({async fetcher(url,{signal,headers,body}){
    sends++;
    assert.ok(url.endsWith('/travel/mcp'));assert.ok(!headers.Authorization);
    assert.deepEqual(JSON.parse(body).params.arguments,{keys});
    if(mode==='slow') await new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(Error('test timeout')),1400);
      signal.addEventListener('abort',()=>{clearTimeout(timeout);reject(signal.reason);},{once:true});
    });
    return placeReply(body,[{name:'current'}],mode);
  }});
  const snapshot=(_,page)=>({local:true,items:[page]});
  const guest=client.travelCatalog(snapshot);
  await assert.rejects(guest.search(keys,AbortSignal.timeout(40)),/连接|timeout|aborted/i);
  assert.equal(sends,1);
  const c=new AbortController(), pending=guest.search(keys,c.signal);
  c.abort();await assert.rejects(pending,/连接|aborted/i);
  const active=guest.search(keys);
  client.logout();await assert.rejects(active,/登录已结束/);
  await assert.rejects(guest.search(keys),/登录已结束/);
  for(mode of [401,403,428,429])await assert.rejects(client.travelCatalog(snapshot).search(keys),{status:mode});
  mode=200;
  assert.deepEqual(await client.travelCatalog(snapshot).search(keys),{items:[{name:'current'}]});
});

test('an unresponsive public transport cannot supply a snapshot or mutate the next page',async t=>{
  const {readTravelPage}=await import('./app/online-client.mjs');
  t.mock.timers.enable({apis:['setTimeout']});
  const slow=Promise.withResolvers(),key=['a'.repeat(64)];
  let signal,calls=0;
  const client=createOnlineClient({fetcher:(_url,options)=>{
    calls++;
    signal=options.signal;
    return JSON.parse(options.body).params.arguments.page===1?placeReply(options.body,[{name:'new page'}]):slow.promise;
  }});
  const catalog=client.travelCatalog((_,page)=>({items:[page],local:true}));
  const first=readTravelPage(undefined,stop=>catalog.search(key,stop));
  await new Promise(resolve=>setImmediate(resolve));
  t.mock.timers.tick(2200);
  assert.ok(signal.aborted);
  await assert.rejects(first,/连接/);
  slow.resolve(response({items:['late']}));
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(await catalog.search(key,undefined,1),{items:[{name:'new page'}]});
  assert.equal(calls,2);
});

test('an isolated first-page connection stall gets one bounded read and no late response',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const sent=[],late=Promise.withResolvers();
  const client=createOnlineClient({fetcher:(url,options)=>{
    sent.push({url,options});
    if(sent.length===1)return late.promise;
    return placeReply(options.body,[{name:'current'}]);
  }});
  const keys=['b'.repeat(64)],signal=new AbortController().signal;
  const read=client.travelCatalog().search(keys,signal);
  t.mock.timers.tick(799);
  assert.equal(sent.length,1);
  t.mock.timers.tick(1);
  assert.deepEqual(await read,{items:[{name:'current'}]});
  assert.equal(sent.length,2);
  assert.equal(sent[0].options.signal.aborted,true);
  assert.equal(sent[1].options.signal.aborted,false);
  assert.equal(sent[0].url,sent[1].url);
  assert.equal(sent[0].options.body,sent[1].options.body);
  assert.equal(sent[1].options.headers.Authorization,undefined);
  late.resolve(response({items:['stale']}));
  await new Promise(resolve=>setImmediate(resolve));
  t.mock.timers.tick(10000);
  assert.equal(sent.length,2);
});

test('only a refused or reset anonymous place read retries once on the same scope',async()=>{
  const key='a'.repeat(64);
  for(const scenario of ['reset','refused','cancelled','response','publish']){
    const stop=new AbortController(),sent=[];
    const api=createOnlineClient({fetcher:async(url,init)=>{
      sent.push({url,body:init.body});
      assert.equal(init.headers.Authorization,undefined);
      if(scenario==='cancelled')stop.abort();
      if(scenario==='response')return new Response('',{status:503});
      if(scenario==='reset'&&sent.length===2)return placeReply(init.body,[]);
      throw Object.assign(new TypeError('fetch failed'),{cause:{code:scenario==='reset'?'ECONNRESET':'ECONNREFUSED'}});
    }}).travelCatalog();
    if(scenario==='publish')await assert.rejects(api.publish([]));
    else if(scenario==='reset')assert.deepEqual(await api.search([key],stop.signal,2),{items:[]});
    else await assert.rejects(api.search([key],stop.signal,2));
    assert.equal(sent.length,['reset','refused'].includes(scenario)?2:1);
    if(sent.length===2)assert.deepEqual(sent[0],sent[1]);
  }
});
