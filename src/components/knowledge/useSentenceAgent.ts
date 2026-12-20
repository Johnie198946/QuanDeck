import {useFormQuestion} from '../chat/useFormQuestion';
import {useWorkdeck} from '../../state/WorkdeckContext';
import {toolContext} from '../../state/workspaceChat';
import {useEffect,useRef,useState} from 'react';
import {probeStudioLinks} from '../../data/studioStore';
import {desktopHost} from '../../integration/desktop';
import {watchNoteProgress} from '../../integration/assistantQuestions';
import {readCardDesign,readCardMedia,type CardStage} from '../../data/agentCard';
import {assertCardSize,composedFields,sentenceLimit,type SentenceFields} from '../../data/sentenceCards';
import {templates} from '../../data/sentenceTemplates';

type Running=CardStage&{start:number; pictures:boolean};
type Input={previous?:SentenceFields;source:string;local:SentenceFields;context?:string;autoStart?:boolean;
  warn:(message:string)=>void;onLocalImage:(next:SentenceFields)=>void};
const match=(a:string,b:string)=>a.trim()===b.trim();

export function useSentenceAgent({previous,source,local,context,autoStart,warn,onLocalImage}:Input){
  const host=typeof window!=='undefined'?desktopHost():undefined;
  const connected=!!host?.composeSentence;
  const {api}=useWorkdeck();
  const lookup=useFormQuestion(source,'note');
  const [notice,show]=useState('');
  const [automatic,choose]=useState(previous?!!previous.design:connected);
  const [draft,set]=useState(previous?.design?previous:undefined);
  const [prior,keep]=useState<SentenceFields>();
  const [change,request]=useState('');
  const [editing,edit]=useState(!!previous?.design&&!connected);
  const [raw,recover]=useState('');
  const [running,busy]=useState<Running>();
  const job=useRef<{id:string;unsubscribe?:(()=>void)}|undefined>(undefined);
  const ready=draft&&match(source,draft.text)?draft:undefined;
  const preview=automatic?ready:local;
  const provider=running?.provider||preview?.design?.provider;
  const name=provider==='codex'?'Codex':provider==='claude'?'Claude':provider==='workbuddy'?'WorkBuddy':provider||'Agent';
  const interim=running?.draft?composedFields(source,running.draft,running.media,ready):undefined;
  function stop(unmount=false){
    const pending=job.current;
    if(!pending)return;
    job.current=undefined;
    pending.unsubscribe?.();
    void host?.stopAssistant?.(pending.id).catch(()=>{});
    if(!unmount){busy(undefined);warn('已停止，本轮没有写入正文。')}
  }
  function useDraft(){
    if(!interim||!job.current)return;
    stop(true);busy(undefined);keep(ready);set(interim);request('');warn('');edit(false);
  }
  function switchMode(value:boolean){
    if(job.current)return;
    choose(value);warn('');edit(false);recover('');
  }
  async function run(pictures=false){
    if(job.current||!host?.composeSentence||!source.trim()||source.length>sentenceLimit)return;
    if(!pictures&&change.trim()&&ready&&!readCardDesign(ready.design)){
      warn('请补全标题和内容后继续。');return;
    }
    const requestId=crypto.randomUUID();
    const event={id:requestId,unsubscribe:watchNoteProgress(host,requestId,e=>{
      if(job.current?.id===requestId&&e.card)busy(current=>current?{...current,...e.card}:current);
    })};
    job.current=event;
    busy({start:Date.now(),stage:'compose',provider:'',pictures});
    recover('');warn('');
    try{
      const patch=automatic&&ready&&!pictures?change.trim():'';
      show('');
      const response=patch&&lookup.ask(patch,{},source,true);
      if(response){
        const result=await response;
        if(job.current===event){show(result.text);request('')}
        return;
      }
      lookup.clear();
      const input=patch?await toolContext(api,patch,context||'',4000):context;
      if(job.current!==event)return;
      const reply=await host.composeSentence({
        requestId,text:source,mode:pictures?'pictures':'design',context:input||undefined,
        prior:patch||pictures?preview?.design:undefined,change:patch||undefined,
        layout:pictures&&!automatic?templates[local.template].name:undefined,
      },links=>probeStudioLinks(links,()=>job.current!==event));
      if(job.current!==event)return;
      if(reply.requestId!==requestId)throw Error('回执已过期，请重新生成。');
      const media=readCardMedia(reply.media);
      if(pictures){
        if(!media?.pictures.length||!preview)throw Error('暂未找到可展示的照片，可以换成具体的地点或提供官网。');
        const next={...preview,media};
        assertCardSize(next);
        if(automatic){keep(ready);set(next)}else onLocalImage(next);
        return;
      }
      const design=readCardDesign(reply.design);
      if(!design){
        recover(reply.raw??'');
        throw Error('这次回复没有形成完整卡片。可重新生成，或用本机版式整理。');
      }
      const next=composedFields(source,design,media,ready);
      assertCardSize(next);
      keep(ready);set(next);edit(false);request('');
    }catch(e){
      if(job.current===event)warn(e instanceof Error?e.message.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/,''):'生成中断，请重试。');
    }finally{
      event.unsubscribe?.();
      if(job.current===event){job.current=undefined;busy(undefined)}
    }
  }
  // Initial generation is only triggered by the explicit home card action.
  // Queueing lets StrictMode discard the first mount without a second request.
  const initial=useRef(!!autoStart);
  useEffect(()=>{
    let live=true;
    if(initial.current)queueMicrotask(()=>{
      if(live&&initial.current){initial.current=false;void run()}
    });
    return ()=>{live=false;stop(true)};
  },[]);
  const undo=prior&&match(prior.text,source)?()=>{keep(ready);set(prior);edit(false);request('');warn('')}:undefined;
  return {notice,interim,useDraft,connected,automatic,switchMode,edit,editing,ready,preview,change,request,set,name,running,run,raw,stop,undo};
}
