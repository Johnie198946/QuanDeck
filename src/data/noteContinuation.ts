import {hasSecret,isLocalOnly} from './chat/privacy';
import type {Studio,StudioRequest,StudioTurn} from './travelStudio';
import {scopeKey} from './workNote';

// Only a standalone request to continue can reuse attachments. A new instruction
// such as “继续研究另一个项目” must go through normal routing.
export function asksToContinue(text:string){
  if(typeof text!=='string'||text.length>80)return false;
  const command=text.replace(/\s+/gu,'').replace(/[。.!！]+$/u,'');
  return /^(?:continue|retry|继续上一条|接着上一条)$/iu.test(command)||
    /^(?:请你?|麻烦你?)?(?:帮我)?(?:再?(?:继续|接着)(?:(?:上次|之前|刚才|刚刚|上一轮|上一个|上面)(?:的)?)?(?:任务|问题|请求|分析|研究|梳理|整理|处理|回答|说|写|做|来|生成|发送)?|重试|再试(?:一次|一下)|重新发送|重新生成)吧?$/u.test(command);
}

function sameScope(t:StudioTurn,studio:Studio){
  const owner=scopeKey(studio.work?.owner);
  return (t.memoryScope??t.work?.owner??'')===owner&&(!t.work||t.work.owner===owner)&&
    (t.direct||JSON.stringify(t.work?.refs??[])===JSON.stringify(studio.work?.refs.map(r=>r.key)??[]));
}

// Old clients could send just “继续” and save a generic clarification. Do not
// walk past a real answer, a different request, or any other conversation.
export function missedContinuation(t:StudioTurn){
  if(!asksToContinue(t.question)||t.media||t.reference||t.work?.quote||t.work?.remarks?.length||t.channel||
    t.result?.photoPages||t.result?.work?.blocks?.length||t.result?.shape?.sources?.length)return false;
  const answer=t.result?.work?.answer||t.result?.shape?.answer;
  return !!answer&&/^(?:请问)?[你您]?(?:想|希望|要|打算)?(?:让|请)?我?继续(?:处理|完成|进行|分析)?(?:哪一?(?:项|个|件|条|部分|步)|什么)(?:任务|工作|问题|事情|内容|话题|部分)?[呢吗]?\??$/u.test(
    answer.normalize('NFKC').replace(/[\s,。]/gu,''));
}

export function failedNoteTurn(studio:Studio|undefined,text:string,admittedId?:string):StudioTurn|undefined{
  if(studio?.kind!=='note'||!asksToContinue(text))return;
  let i=studio.turns.length-1;
  if(admittedId){
    if(studio.turns[i]?.id!==admittedId)return;
    i--;
  }
  for(;i>=0;i--){
    const t=studio.turns[i];
    if(!sameScope(t,studio)||t.stopped||t.dismissed||t.workspace||t.impact||t.dialogue||t.operation||
      t.candidates||t.originalId||t.imageCount||t.bookingFor||t.channel==='travel'||t.memoryOmitted&&!t.direct||
      t.mode!=='note'&&!(t.mode==='ideas'&&t.interpret?.scope==='note'))return;
    if(t.result){
      if(missedContinuation(t))continue;
      return;
    }
    if(!t.error||!t.question?.trim()||hasSecret(t.question)||isLocalOnly(t.question))return;
    // Never replay an accepted action or one whose receipt is uncertain.
    // A photo batch has its own verified, read-only progress checkpoint.
    if(!t.media?.photoBrief&&(t.timing?.acceptedMs!==undefined||/受理结果未知|受理状态不明|可能已发送|可能已受理/u.test(t.error)))return;
    if(!t.media&&!t.reference&&asksToContinue(t.question))continue;
    return t;
  }
}

// Compare against the saved note again in the write transaction and at IPC
// admission. No draft, path, or attachment outside this original turn is read.
export function checkNoteContinuation(studio:Studio,turn:StudioTurn,request?:StudioRequest){
  const link=turn.continuation;
  if(!link)return;
  const source=failedNoteTurn(studio,link.text,turn.id);
  // The automatic routing step may choose a channel only after admission.
  const routed=source?.interpret&&!turn.interpret&&turn.resolved&&!source.media&&!source.reference;
  if(request&&(request.requestId!==turn.id||request.question!==turn.question||request.mode!==turn.mode||
      !!request.direct!==!!turn.direct||request.channel!==turn.channel||
      JSON.stringify(request.imageIds??[])!==JSON.stringify(turn.media?.imageIds??[])))
    throw Error('本次提问与已保存的内容不符，请从原消息重新生成。');
  if(!source||turn.stopped||turn.dismissed||turn.result||turn.error||
      JSON.stringify(source.page)!==JSON.stringify(turn.page)||source.id!==link.turnId||source.question!==turn.question||!!source.direct!==!!turn.direct||
      !sameScope(turn,studio)||!routed&&source.channel!==turn.channel||
      JSON.stringify(source.media)!==JSON.stringify(turn.media)||
      JSON.stringify(source.reference)!==JSON.stringify(turn.reference))
    throw Error('原提问、附件或项目已变化，请从原消息重新生成。');
}
