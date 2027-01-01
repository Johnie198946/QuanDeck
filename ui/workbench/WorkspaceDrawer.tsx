import {useLayoutEffect, useRef} from 'react';
import {Icon,type IconName} from '../../src/components/ui/Icon';
import {QuanDeckLogo} from '../../src/components/brand/QuanDeckLogo';
import {useKnowledgeLibrary} from '../../src/components/knowledge/useKnowledgeLibrary';
import type {MainPage} from '../../src/components/layout/ProductNavigation';

export type DeskActions={
  library:()=>void; schedule:()=>void; tasks:()=>void;
  project:()=>void; note:()=>void; read:(id:string)=>void;
};

// Use the existing skip-link destination. Selecting a page from the
// keyboard should not require tabbing through the entire rail again.
export function openDeskPage(open:()=>void,keyboard:boolean){
  const origin=document.activeElement;
  open();
  if(keyboard&&document.activeElement===origin&&!document.querySelector('dialog:modal'))
    document.getElementById('qd-page-content')?.focus({preventScroll:true});
}

export function WorkspaceDrawer({page,createOnly,actions,navigate,settings,close,report,name,projects}:{
  page:MainPage|'report'; createOnly:boolean; actions:DeskActions; navigate:(page:MainPage)=>void;
  settings:()=>void;close:()=>void;report:()=>void;name:string;projects:number;
}){
  const ref=useRef<HTMLDialogElement>(null);
  const {library}=useKnowledgeLibrary();
  const recent=library.notes.filter(o=>!o.archivedAt).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)).slice(0,5);
  useLayoutEffect(()=>{
    const el=ref.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  // Keep the native dialog in the top layer through its return trip. Reversing
  // the CSS transition also handles closing before the opening reveal finishes.
  function dismiss(next?:()=>void,keyboard=false) {
    const el=ref.current;
    if (!el?.open || el.dataset.closing) return;
    el.dataset.closing='true';
    const finish=()=>{
      if (!el.open || ref.current!==el) return;
      el.close();
      close();
      if(next)openDeskPage(next,keyboard);
    };
    const transition=el.getAnimations().find(a=>a instanceof CSSTransition && a.transitionProperty==='clip-path');
    if (transition) void transition.finished.then(finish,finish);
    else finish();
  }
  function action(label:string,icon:IconName,fn:()=>void,current?:boolean,aside?:string){
    return <button type="button" key={label} aria-current={current?'page':undefined}
      onClick={event=>dismiss(fn,event.detail===0&&fn!==settings)}>
      <span className="qr-drawer-link"><Icon name={icon} size={16}/><span>{label}</span>{aside&&<small>{aside}</small>}</span>
    </button>;
  }
  return <dialog className="qr-desk-drawer" ref={ref} aria-label={createOnly?'新建':'工作台导航'}
    data-create={createOnly||undefined}
    onCancel={e=>{e.preventDefault();dismiss()}} onClick={e=>{if(e.target===e.currentTarget)dismiss()}}>
    <section>
      <header>{createOnly?<b>新建</b>:<QuanDeckLogo/>}<button type="button" aria-label="关闭导航" onClick={()=>dismiss()}><Icon name="close" size={16}/></button></header>
      <div className="qr-drawer-scroll">{!createOnly&&<>
        <div className="qr-drawer-primary">
        {action('首页','home',()=>navigate('home'),page==='home')}
        {action('帮你记','pencil',()=>navigate('notes'),page==='notes')}
        {action('帮你管','check-square',()=>navigate('projects'),page==='projects')}
        {action('工作汇报','chart',report,page==='report')}
        </div>
        <hr/>
        {action('帮你找','search',()=>navigate('search'),page==='search')}
        {action('笔记库','bookmark',actions.library)}
        {action('日程待办','calendar',actions.schedule)}
        {action('我的项目','folder',()=>navigate('projects'),false,String(projects))}
        {action('全部任务','list-bullets',actions.tasks)}
        {action('帮你想','bulb',()=>navigate('ideas'),page==='ideas')}
        {action('帮你盯','clock',()=>navigate('monitor'),page==='monitor')}
        {!!recent.length&&<h3>最近更新</h3>}
        {recent.map(n=><button type="button" key={n.id} title={n.title} onClick={event=>dismiss(()=>actions.read(n.id),event.detail===0)}>
          <span className="qr-drawer-link"><Icon name={n.studio?.kind==='travel'?'map':'pencil'} size={16}/><span>{n.title||'未命名笔记'}</span></span></button>)}
        <h3>创建</h3>
      </>}
        {action('新建项目','folder',actions.project)}
        {action('记下灵感','pencil',actions.note)}
        {action('一起梳理','message',()=>navigate('notes'))}
      </div>
      {!createOnly&&<footer>{action(name||'我的工作台','user',settings,false,'设置')}</footer>}
    </section>
  </dialog>;
}
