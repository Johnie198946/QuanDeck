import type {StudioProgress} from './travelStudio';

/** Offsets measured by the owner of the write. No prompt, reply, provider trace
 * or wall-clock subtraction is needed, including after a reconnect. */
export interface StudioTiming {
  receivedMs:number;
  connectingMs?:number;
  sessionWaitMs?:number;
  dispatchMs?:number;
  sourceSetup?:StudioProgress['sourceSetup'];
  acceptedMs?:number;
  firstActivityMs?:number;
  firstOutputMs?:number;
  firstTextMs?:number;
  firstPreviewMs?:number;
  travelIntentMs?:number;
  placeStartMs?:number;
  placeEndMs?:number;
  firstDayMs?:number;
  allDaysMs?:number;
  sourceReviewMs?:number;
  costReviewMs?:number;
  retries?:number;
  firstRetryMs?:number;
  httpsMs?:number;
}

export function studioClock(now=()=>performance.now()){
  const start=now(),elapsed=()=>Math.max(0,Math.round(now()-start));
  const times:Omit<StudioTiming,'receivedMs'>={};
  let openingAt:number|undefined;
  const started=new Set<'sources'|'costs'>();
  return {
    observe({sent,source,sourceSetup,travelStep,text,excerpt,ideas,flightCards,firstActivity,draftDays,preview,planning}:StudioProgress){
      if(travelStep==='understood')times.travelIntentMs??=elapsed();
      if(travelStep==='matching')times.placeStartMs??=elapsed();
      if(travelStep==='received'&&times.placeStartMs!==undefined)times.placeEndMs??=elapsed();
      if(source==='connecting')times.connectingMs??=elapsed();
      if(source==='opening')openingAt??=elapsed();
      if(source==='opened'&&openingAt!==undefined)times.sessionWaitMs??=elapsed()-openingAt;
      if(source==='dispatching'&&times.dispatchMs===undefined){
        times.dispatchMs=elapsed();
        if(sourceSetup)times.sourceSetup=sourceSetup;
      }
      if(sent||source==='accepted')times.acceptedMs??=elapsed();
      if(source==='reconnecting'||source==='retrying'){
        times.retries=(times.retries??0)+1;
        times.firstRetryMs??=elapsed();
      }
      if(source==='https')times.httpsMs??=elapsed();
      if(source==='responding'||source==='output')times.firstActivityMs??=elapsed();
      if(source==='output')times.firstOutputMs??=elapsed();
      if(text?.trim()||excerpt?.text.trim())times.firstTextMs??=elapsed();
      // A streamed title or partial event can be shown, but only parsed
      // previews establish how many days are actually available for reuse.
      if(firstActivity||draftDays?.length||ideas?.length||flightCards?.length||preview?.catalog?.outline?.days.length||preview?.coverOnly&&preview.shape?.places?.length)times.firstPreviewMs??=elapsed();
      if(preview?.mode==='plan'&&preview.shape.days.length){
        times.firstDayMs??=elapsed();
        if(preview.shape.days.length===(planning?.total??preview.planning?.total))times.allDaysMs??=elapsed();
      }
      // Report when the full proposal has a result, including an explicit
      // gap. A later correction can reopen a check. Do not time skipped work.
      const checks=planning??preview?.planning;
      if(checks)for(const name of ['sources','costs'] as const){
        const key=name==='sources'?'sourceReviewMs':'costReviewMs';
        if(checks[name]==='running')started.add(name);
        if(checks[name]==='done'||checks[name]==='partial'){
          if(started.has(name)&&preview?.mode==='plan'&&preview.shape.days.length===checks.total)times[key]??=elapsed();
        }else delete times[key];
      }
    },
    finish:():StudioTiming=>({...times,receivedMs:elapsed()})
  };
}

export function timingLabel(value:StudioTiming){
  const seconds=(ms:number)=>ms<1000?ms+' 毫秒':(ms/1000).toFixed(1)+' 秒';
  const {connectingMs,sessionWaitMs,dispatchMs,sourceSetup,receivedMs,acceptedMs,firstActivityMs,firstOutputMs,firstTextMs,retries,firstRetryMs,httpsMs}=value;
  const {firstPreviewMs,firstDayMs,allDaysMs,sourceReviewMs,costReviewMs,travelIntentMs,placeStartMs,placeEndMs}=value;
  return [
    '本轮用时 '+seconds(receivedMs),
    dispatchMs!==undefined&&connectingMs!==undefined&&dispatchMs>=connectingMs&&
      (sourceSetup==='reused'?'沿用会话':sourceSetup==='prepared'?'接入预备会话':'准备连接')+'用时 '+seconds(dispatchMs-connectingMs),
    sessionWaitMs!==undefined&&'其中打开会话 '+seconds(sessionWaitMs),
    dispatchMs!==undefined&&firstTextMs!==undefined&&firstTextMs>=dispatchMs&&'发出后 '+seconds(firstTextMs-dispatchMs)+' 收到首段',
    acceptedMs!==undefined&&seconds(acceptedMs)+' 后受理',
    firstRetryMs!==undefined&&seconds(firstRetryMs)+' 后首次重试',
    httpsMs!==undefined&&seconds(httpsMs)+' 后切换为 HTTPS',
    firstActivityMs!==undefined&&seconds(firstActivityMs)+' 后收到处理信号',
    firstOutputMs!==undefined&&seconds(firstOutputMs)+' 后开始返回内容',
    dispatchMs===undefined&&firstTextMs!==undefined&&seconds(firstTextMs)+' 后收到首段',
    travelIntentMs!==undefined&&seconds(travelIntentMs)+' 后确认意图',
    firstPreviewMs!==undefined&&seconds(firstPreviewMs)+' 后收到首个预览',
    placeStartMs!==undefined&&placeEndMs!==undefined&&placeEndMs>=placeStartMs&&'地点查询用时 '+seconds(placeEndMs-placeStartMs),
    firstDayMs!==undefined&&firstDayMs!==allDaysMs&&seconds(firstDayMs)+' 后收到首日草稿',
    allDaysMs!==undefined&&seconds(allDaysMs)+' 后收到全程草稿',
    sourceReviewMs!==undefined&&seconds(sourceReviewMs)+' 后收到来源核验结果',
    costReviewMs!==undefined&&seconds(costReviewMs)+' 后收到费用核对结果',
    !!retries&&'Agent 重试 '+retries+' 次',
  ].filter(Boolean).join(' · ');
}

/** Status is independent of the document action. Do not call a connection
 * acknowledgement a first paragraph, or turn a retry into a second request. */
export function studioWaitLabel(p:StudioProgress){
  if(p.source==='reconnecting')return p.proxyHint?'Codex 多次重连，可在连接设置中检查系统代理':'连接中断，正在重连';
  if(p.source==='retrying')return 'Agent 正在重试';
  if(p.source==='https')return '已切换为 HTTPS，等待回复';
  if(p.readingPhotos){
    const {done,total,method,phase,first,last,prepared}=p.readingPhotos;
    if(done<total&&method==='vision'&&phase){
      if(phase==='prepare')return '正在准备照片 · 已准备 '+(prepared??done)+' / '+total+' 张';
      const range=first===last?String(first):first+'–'+last;
      const action=phase==='retry'?'重新读取':p.source==='output'?'正在接收':p.source==='accepted'||p.source==='responding'?'正在读取':
        p.source==='connecting'||p.source==='opening'?'正在连接，待发送':'正在发送';
      return action+'图 '+range+' · '+(done?'已读 '+done+' / '+total+' 张':'共 '+total+' 张');
    }
    return done===total?'正在汇总 '+total+' 张照片的内容':
      (method==='ocr'?'本机识别文字':'正在逐图核对')+' · 已处理 '+done+' / '+total+' 张';
  }
  if(p.source==='restoring')return '正在恢复对话';
  if(p.stage!=='searching'||p.text?.trim()||p.excerpt)return;
  if(p.source==='connecting')return '正在连接 Agent';
  if(p.source==='opening')return '正在打开 Agent 会话，消息尚未发送';
  if(p.source==='opened')return '会话已打开，准备发送';
  if(p.source==='dispatching')return '等待 Agent 确认接收';
  if(p.source==='output')return '已收到内容，正在整理';
  if(p.source==='responding')return 'Agent 正在处理，等待首段';
  if(p.source==='accepted')return '已受理，等待回复';
}
