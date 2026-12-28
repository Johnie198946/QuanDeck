import {ResultMarkdown} from '../../../src/components/results/ResultDocument';
import {useRef,useState,type ReactNode} from 'react';
import {Icon,type IconName} from '../../../src/components/ui/Icon';
import {Popover} from '../../../src/components/ui/Popover';
import {DialogCloseButton,ModalDialog} from '../../../src/components/ui/ModalDialog';
import {editStudio} from '../../../src/data/studioStore';
import type {StudioMode,StudioTurn} from '../../../src/data/travelStudio';
import {useStudio,message} from './context';
import {TripCollector} from './TripOriginals';
import {AddMaterial,type Clip} from './AddMaterial';
import {NoteOptionsSlot,type NoteOptionsTarget} from '../NoteOptions';

const glyphs={
  body:'M6 2.5h8l4.5 4.6v14H6zM14 3v5h4M9 12h6M9 16h6',
  guide:'M12 6c-3-2-5-2-10-2v15c5 0 7 0 10 2 3-2 5-2 10-2V4c-5 0-7 0-10 2v15',
  saved:'M12 21C9 18.4 2 13 2 7.8a5.5 5.5 0 0 1 10-3 5.5 5.5 0 0 1 10 3C22 13 15 18.4 12 21Z',
  history:'M3 11a9 9 0 1 1 2.1 6.9M3 5.5V11h5.5M12 7v5l3.3 2.1',
  panel:'M3 4.5h18v15H3zM10 4.5v15',
  spark:'M14 4l2.2 6.5L22 13l-5.8 2.2L14 22l-2.5-6.8L5 13l6.5-2.5L14 4zM5 2v6M2 5h6',
  more:'M5 12h.1M12 12h.1M19 12h.1'
};
export function Mark({name,size=16}:{name:keyof typeof glyphs;size?:number}){
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={name==='more'?2.4:1.7}><path d={glyphs[name]}/></svg>;
}

interface Choice {icon:IconName;name:string;run:()=>void;disabled?:boolean}
export function Choices({name,trigger,options,up=false,button='qds-text',noteTools}:{name:string;trigger:ReactNode;options:Choice[];up?:boolean;button?:string;noteTools?:NoteOptionsTarget}){
  const [open,toggle]=useState(false);
  const local=useRef<HTMLButtonElement>(null);
  const anchor=noteTools?.anchor??local;
  function close(){toggle(false);anchor.current?.focus({preventScroll:true})}
  return <div className="qds-menu">
    <button type="button" className={button} ref={anchor} aria-haspopup="dialog" aria-label={name} aria-expanded={open} title={name} onClick={()=>toggle(!open)}>{trigger}</button>
    <Popover open={open} onClose={()=>toggle(false)} align={up?'left':'right'} label={name} className={'qds-options'+(up?' qds-options-up':'')}>
      {options.map(v=><button type="button" key={v.name} disabled={v.disabled} onClick={()=>{close();v.run()}}>
        <Icon name={v.icon} size={15}/>{v.name}
      </button>)}
      {noteTools&&<NoteOptionsSlot options={noteTools} close={close}/>}
    </Popover>
  </div>;
}
export function ComposeAs({send,label='整理成',seed,sent}:{seed?:string;sent?:()=>void;send?:(mode:StudioMode)=>void;label?:string}){
  const {ask,busy,studio,canFinish,finish,brief,organize}=useStudio();
  const items:[StudioMode,string,IconName,string][]=[
    ['plan','建议日程','map','请结合我的想法和已选地点，给一版可调整的逐日建议，核对路线、费用和换乘。'],
    ['explore','探索地点','map-pin','按我的旅行偏好，找 6 个值得去的地点，附实景照片和具体玩法。']
  ];
  if(studio.kind==='travel'){
    const options:Choice[]=items.reverse().map(([mode,name,icon,q])=>({name,icon,disabled:busy,run:()=>send?send(mode):ask(mode,q)}));
    options.unshift({icon:'calendar',name:'调整旅行条件',run:brief});
    if(canFinish)options.push({icon:'document',name:studio.planning||!studio.generated?'生成文档':'查看文档',run:finish});
    return <Choices name="旅行工具" up={!!send} trigger={<><Icon name="map" size={14}/>旅行工具<Icon name="chevron-down" size={12}/></>} options={options}/>;
  }
  return <button type="button" className="qds-text" onClick={()=>organize(seed,sent)} disabled={busy} aria-haspopup="dialog">{send?<Mark name="body" size={14}/>:<Mark name="spark" size={14}/>}{label}<Icon name="chevron-down" size={12}/></button>;
}
export function History({choose,close}:{choose:(v:StudioTurn)=>void;close:()=>void}){
  const {studio,go}=useStudio();
  const drafts=studio.turns.filter(t=>t.result?.shape.document||t.result?.shape.days.length).reverse();
  return <ModalDialog className="qds-modal qds-history" aria-label="成稿记录" onDismiss={close} dismissOnBackdrop>
    <header><strong>成稿记录</strong><DialogCloseButton label="关闭" onClick={close}/></header>
    <div className="qds-dialog-scroll">
      {studio.beforeGuide&&<details className="qds-archive"><summary>更新手册前的原文 · {studio.beforeGuide.title}</summary>
        <div><ResultMarkdown documentBody text={studio.beforeGuide.body}/></div></details>}
      {!drafts.length&&!studio.beforeGuide&&<p>整理成文档或手册后，可以在这里回看每一稿。</p>}
      {drafts.map(t=><button key={t.id} type="button" onClick={()=>choose(t)}>
        <Mark name={t.result!.shape.days.length?'guide':'body'}/>
        <span>{t.result!.shape.title||t.question.slice(0,32)}
          <small>{new Date(t.result!.at).toLocaleString('zh-CN')} · {t.applied?'已写入':'未应用'}</small>
        </span><Icon name="chevron-right" size={16}/>
      </button>)}
    </div>
    <footer><button className="qds-action" type="button" onClick={()=>{close();go('sources')}}>原稿与来源</button></footer>
  </ModalDialog>;
}
export function Attach({close,initial,saved}:{close:()=>void;initial?:string;saved?:()=>void}){
  const {note,studio,notify}=useStudio();
  async function save(clip:Clip){
    try{
      await editStudio(note.id,(_,draft)=>{
        if(draft.clips.some(c=>clip.url?clip.url===c.url:!c.url&&c.body===clip.body))throw Error('已经在这篇笔记的素材里了');
        draft.clips.push(clip);
      });
      close();notify('已添加到来源，下次提问时一同参考');
    }catch(e){notify(message(e),true)}
  }
  if(studio.kind==='travel')return <TripCollector close={close} initial={initial} saved={saved}/>;
  return <AddMaterial existing={studio.clips} save={v=>void save(v)} close={close}/>;
}
