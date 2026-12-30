import {placeHeaders,placeRequest,placeResult,placeService} from './travel-mcp.mjs';
import {createPlaceReads} from './online-place-reads.mjs';
import {randomUUID} from 'node:crypto';
import {createMaterialSession,maxBytes} from './online-materials.mjs';

const platform='https://www.t-react.com', base='/quandeck/v1';
const places=new URL(placeService).pathname;
const invalid=()=>Error('在线服务未返回有效结果，请稍后重试。');
const signedOut=()=>Error('本次登录已结束，请重新登录。');
const errors={
  400:'请检查输入的内容、出发地和日期。',
  401:'登录已过期或验证码不正确，请重新登录。',
  403:'此账号没有访问权限。',
  404:'未找到在线资料，请刷新后重试。',
  409:'在线资料已变化，请刷新列表并核对版本后再操作。',
  413:'资料超过大小或账号容量限制。',
  422:'请检查手机号、验证码或填写的内容。',
  428:'请先阅读并确认当前版本的用户协议。',
  429:'操作过于频繁，请稍后重试。',
  507:'服务器可用空间不足，未保存资料。',
};
const unavailable='连接失败，请检查网络。上传或移除遇到中断时，请刷新列表核对结果。';

// The caller may need to distinguish its own deadline from a server
// rejection, loss of connectivity or cancellation of the whole turn.
export class TravelPageTimeout extends Error {}

// Only a closed category crosses the bridge. Keep transport details and
// server-provided text out of saved receipts and the search panel.
export function placeReadIssue(error){
  if(error?.status===401||error?.status===403)return 'denied';
  if(error?.status===429)return 'limited';
  if(error instanceof TravelPageTimeout||error?.status===408||error?.status===504)return 'timeout';
}

// Bound the wait even for transports which ignore abort during connection.
export async function readTravelPage(signal,search,waitMs=2200){
  signal?.throwIfAborted();
  const deadline=new AbortController();
  const stop=signal?AbortSignal.any([signal,deadline.signal]):deadline.signal;
  let interrupt;
  const stopped=new Promise((_,reject)=>{
    interrupt=()=>reject(stop.reason);
    stop.addEventListener('abort',interrupt,{once:true});
  });
  const timer=setTimeout(()=>deadline.abort(new TravelPageTimeout(unavailable)),waitMs);
  try{
    const pending=Promise.resolve().then(()=>{stop.throwIfAborted();return search(stop)});
    return await Promise.race([pending,stopped]);
  }finally{
    clearTimeout(timer);
    stop.removeEventListener('abort',interrupt);
  }
}

const phone=value=>{
  if (typeof value!=='string' || !/^(?:\+86)?1[3-9]\d{9}$/.test(value.trim())) throw Error('请输入有效的中国大陆手机号。');
  return value.trim();
};
async function limited(response,limit) {
  if(!response.body || Number(response.headers.get('content-length'))>limit)throw invalid();
  const buffers=[];
  let count=0;
  for await(const chunk of response.body) {
    count+=chunk.length;
    if (count>limit)throw invalid();
    buffers.push(chunk);
  }
  return JSON.parse(Buffer.concat(buffers).toString('utf8'));
}
function agreement(input) {
  if(typeof input.version!=='string' || !input.version || typeof input.title!=='string' ||
    !Array.isArray(input.sections) || !input.sections.length || input.sections.some(s=>typeof s?.title!=='string' ||
      !Array.isArray(s.clauses) || s.clauses.some(c=>typeof c!=='string')))throw invalid();
  return {version:input.version,title:input.title,sections:input.sections.map(({title,clauses})=>({title,clauses}))};
}
function safePreview(result,kind) {
  if(result?.mode!=='search_only' || result.transactions!==false || typeof result.url!=='string' || result.url.length>1800)throw invalid();
  const url=new URL(result.url);
  if(url.origin!=='https://www.google.com' || url.username || url.password || url.hash ||
     url.pathname!=='/travel/'+(kind==='flight'?'flights':'hotels') ||
     [...url.searchParams.keys()].join(',')!=='q' || !url.searchParams.get('q'))throw invalid();
  return url;
}

// One in-memory session for the main workbench. The renderer receives no bearer,
// key or arbitrary HTTP primitive. Do not persist login codes or document text.
export function createOnlineClient({devices,dialogs,project,openExternal,fetcher=fetch}) {
  let session, running=false;
  function logout(){
    session?.controller.abort();
    session?.materials?.clear();
    const controller=new AbortController();
    session={controller,reads:createPlaceReads(controller.signal,signedOut)};
  }
  logout();
  function status() {
    return {signedIn:!!session.subject,agreementRequired:!!session.token&&!session.subject,
      account:session.subject?.slice(0,10)};
  }
  function transport(state) {
    function active() {
      if(state!==session || state.controller.signal.aborted)throw signedOut();
    }
    async function request(path,{method='GET',body,revision,anonymous=false,signal,firstPage}={},limit=384*1024) {
      const isPlaceRead=anonymous&&method==='POST'&&path===places;
      const headers=isPlaceRead?{...placeHeaders}:{Accept:'application/json'};
      if(!anonymous) {
        if(!state.token)throw signedOut();
        headers.Authorization='Bearer '+state.token;
      }
      if(body!==undefined)headers['Content-Type']='application/json';
      if(revision!==undefined)headers['If-Match']='"'+revision+'"';
      const payload=body===undefined?undefined:JSON.stringify(body);
      const transfer=path.startsWith(base+'/materials/');
      for(let attempt=0;attempt<2;attempt++){
        active();
        let response,data;
        try{
          const init={method,body:payload,headers,cache:'no-store',credentials:'omit',
            referrerPolicy:'no-referrer',redirect:'error',
            signal:AbortSignal.any([state.controller.signal,signal??AbortSignal.timeout(transfer?90000:16000)])};
          response=isPlaceRead?
            await state.reads.fetch(fetcher,platform+path,init,firstPage):
            await fetcher(platform+path,init);
          if(response.ok) data=await limited(response,limit);
          else await response.body?.cancel();
        }catch{
          active();
          // Reuse the exact authenticated bytes, object ID and base revision after
          // one lost acknowledgement. SMS and other POST requests never retry.
          if(transfer && ['PUT','DELETE'].includes(method) && !attempt)continue;
          throw Error(unavailable);
        }
        active();
        if(!response.ok) {
          if(response.status===401 && !anonymous)logout();
          if(response.status===428 && !anonymous){
            state.materials?.clear();
            state.subject=state.materials=state.preview=state.terms=state.acceptId=undefined;
          }
          const error=Error(errors[response.status]??'服务暂时不可用，请稍后重试。');
          error.status=response.status;
          throw error;
        }
        if(!data || typeof data!=='object' || Array.isArray(data))throw invalid();
        return data;
      }
    }
    return {active,request};
  }
  // Only the native travel flow gets these operations. Capture the current
  // lifetime so logout/shutdown cancels pending work, even for a guest. No
  // operation ever sends a bearer, even while an account is connected.
  function travelCatalog(){
    const {reads}=session;
    const {request,active}=transport(session);
    const post=(path,body,signal)=>request(base+'/travel/'+path,{method:'POST',body,signal,anonymous:true});
    return {
      async search(keys,signal,page=0){
        active();
        if(!Array.isArray(keys)||!keys.length||keys.length>4||new Set(keys).size!==keys.length||
          keys.some(k=>typeof k!=='string'||!/^[a-f0-9]{64}$/.test(k))||
          !Number.isInteger(page)||page<0||page>31)throw invalid();
        const args={keys:[...keys],...page&&{page}};
        // Share by public query. Allocate exactly one RPC id per physical job.
        return reads.read(args,signal,async stop=>{
          const id=randomUUID();
          const reply=await request(places,{
            method:'POST',body:placeRequest(id,args),signal:stop,anonymous:true,firstPage:!page&&!!signal
          },512*1024);
          const data=placeResult(reply,id,args.keys.length);
          if(!data)throw invalid();
          return data;
        });
      },
      publish:(items,signal)=>post('cards',{items},signal),
      saveVenue:(venue,signal)=>post('cards',{venue},signal),
    };
  }
  async function command(action) {
    if (!action || typeof action.op!=='string')throw invalid();
    if(action.op==='logout'){logout();return status();}
    if(action.op==='status')return status();
    if(running)throw Error('上一步尚未结束，请稍候。');
    running=true;
    const state=session;
    const {active,request}=transport(state);
    async function checkSession(){
      let identity;
      try{identity=await request(base+'/session');}
      catch(error){if(error.status===428)return status(); throw error;}
      if(typeof identity.subject!=='string' || !/^[a-f0-9]{64}$/.test(identity.subject) ||
          identity.transactions!==false || identity.maxBytes!==maxBytes)throw invalid();
      active();
      state.subject=identity.subject;
      state.materials=createMaterialSession({subject:identity.subject,devices,dialogs,project,request,active});
      return status();
    }
    try{
      if(action.op==='terms'){
        const current=agreement(await request('/api/v1/legal/agreement',{anonymous:true}));
        active();
        state.terms=current.version;
        return {terms:current};
      }
      if(action.op==='code' || action.op==='login'){
        if(state.token)throw Error('请先退出当前会话。');
        const number=phone(action.phone);
        if(action.op==='code'){
          const sent=await request('/api/v1/auth/phone/send-code',{method:'POST',body:{phone:number},anonymous:true});
          if(sent.success===false)throw Error('发送未成功，请稍后重试。');
          return {ok:true};
        }
        if(!/^\d{6}$/.test(action.code) || typeof action.code!=='string')throw Error('请输入 6 位验证码。');
        const result=await request('/api/v1/auth/phone/login',{method:'POST',body:{phone:number,code:action.code},anonymous:true});
        const token=result.access_token || result.token;
        if(result.success===false || typeof token!=='string' || !/^[A-Za-z0-9._~+/-]{16,4096}={0,2}$/.test(token))throw Error('请核对手机号和验证码。');
        active();
        state.token=token;
        try { return await checkSession(); } catch(error) { if(session===state)logout(); throw error; }
      }
      if(action.op==='accept'){
        if(!state.token || state.subject || !state.terms || state.terms!==action.version || action.consent!==true)throw invalid();
        state.acceptId??=randomUUID();
        await request('/api/v1/me/agreement-acceptance',{method:'PUT',
          body:{agreement_version:state.terms,source:'web',idempotency_key:state.acceptId}});
        active();
        return await checkSession();
      }
      if(!state.subject)throw signedOut();
      if(action.op==='inspiration'|| action.op==='explore'){
        if(typeof action.query!=='string'|| !action.query.trim() || action.query.trim().length>96)throw Error('请输入 1 到 96 个字的关键词。');
        const result=await request(base+'/'+action.op,{method:'POST',body:{query:action.query.trim()}});
        if(result.source!=='knowledge' || !Array.isArray(result.items) || result.items.length>12 ||
          result.items.some(i=>typeof i?.title!=='string'||typeof i.excerpt!=='string'||
            (i.question!==undefined && typeof i.question!=='string')))throw invalid();
        return {cards:result.items.map(({title,question,excerpt})=>({title,question,excerpt}))};
      }
      if(action.op==='preview'){
        state.preview=undefined;
        const {kind,from,to,city,date,checkout}=action;
        if(!['flight','hotel'].includes(kind))throw invalid();
        const body=kind==='flight'?{kind,from,to,date}:{kind,city,date,checkout};
        if(Object.values(body).some(v=>typeof v!=='string' || v.length>96))throw invalid();
        const url=safePreview(await request(base+'/booking/preview',{method:'POST',body}),kind);
        active();
        state.preview={url,ref:randomUUID()};
        return {preview:{ref:state.preview.ref,summary:url.searchParams.get('q')}};
      }
      if(action.op==='openPreview'){
        if(!state.preview || action.ref!==state.preview.ref)throw Error('请重新查询。');
        const {url}=state.preview;
        state.preview=undefined;
        await openExternal(url.href);
        return {ok:true};
      }
      if(!['upload','list','download','remove','syncKey','readMaterial'].includes(action.op))throw invalid();
      const result=await state.materials.transfer(action);
      active();
      return result;
    }catch(error){
      if(error?.code || error instanceof TypeError || error instanceof SyntaxError || error instanceof RangeError)
        throw Error('操作未完成。请核对项目目录、文件名和设备可用空间。');
      throw error;
    }finally{running=false;}
  }
  function mapAccount(){
    const {subject,materials}=session;
    if(subject&&materials)return {subject,storage:materials.mapStorage};
  }
  return {command,logout,travelCatalog,mapAccount};
}
