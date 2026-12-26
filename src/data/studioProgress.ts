import type {StudioProgress} from './travelStudio';

/** Offsets measured by the owner of the write. No prompt, reply, provider trace
 * or wall-clock subtraction is needed, including after a reconnect. */
export interface StudioTiming {
  receivedMs:number;
  acceptedMs?:number;
  firstActivityMs?:number;
  firstOutputMs?:number;
  firstTextMs?:number;
  retries?:number;
  firstRetryMs?:number;
  httpsMs?:number;
}

export function studioClock(now=()=>performance.now()){
  const start=now(),elapsed=()=>Math.max(0,Math.round(now()-start));
  const times:Omit<StudioTiming,'receivedMs'>={};
  return {
    observe({sent,source,text,excerpt}:StudioProgress){
      if(sent||source==='accepted')times.acceptedMs??=elapsed();
      if(source==='reconnecting'||source==='retrying'){
        times.retries=(times.retries??0)+1;
        times.firstRetryMs??=elapsed();
      }
      if(source==='https')times.httpsMs??=elapsed();
      if(source==='responding'||source==='output')times.firstActivityMs??=elapsed();
      if(source==='output')times.firstOutputMs??=elapsed();
      if(text?.trim()||excerpt?.text.trim())times.firstTextMs??=elapsed();
    },
    finish:():StudioTiming=>({...times,receivedMs:elapsed()})
  };
}

/** Status is independent of the document action. Do not call a connection
 * acknowledgement a first paragraph, or turn a retry into a second request. */
export function studioWaitLabel(p:StudioProgress){
  if(p.source==='reconnecting')return '连接中断，正在重连';
  if(p.source==='retrying')return 'Agent 正在重试';
  if(p.source==='https')return '已切换为 HTTPS，等待回复';
  if(p.source==='restoring')return '正在恢复对话';
  if(p.stage!=='searching'||p.text?.trim()||p.excerpt)return;
  if(p.source==='output')return '已收到内容，正在整理';
  if(p.source==='responding')return 'Agent 正在处理，等待首段';
  if(p.source==='accepted')return '已受理，等待回复';
}
