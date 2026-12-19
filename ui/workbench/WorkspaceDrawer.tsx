import {useLayoutEffect, useRef} from 'react';
import {Icon,type IconName} from '../../src/components/ui/Icon';
import {QuanDeckLogo} from '../../src/components/brand/QuanDeckLogo';
import {useKnowledgeLibrary} from '../../src/components/knowledge/useKnowledgeLibrary';
import type {MainPage} from '../../src/components/layout/TopBar';

export type DeskActions={
  library:()=>void; schedule:()=>void; tasks:()=>void;
  project:()=>void; note:()=>void; read:(id:string)=>void;
};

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
  function action(label:string,icon:IconName,fn:()=>void,current?:boolean,aside?:string){
    return <button type="button" key={label} aria-current={current?'page':undefined} onClick={()=>{close();fn()}}>
      <Icon name={icon} size={17}/><span>{label}</span>{aside&&<small>{aside}</small>}
    </button>;
  }
  return <dialog className="qr-desk-drawer" ref={ref} aria-label={createOnly?'新建':'工作台导航'}
    onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===e.currentTarget&&e.clientX>e.currentTarget.getBoundingClientRect().right)close()}}>
    <section>
      <header>{createOnly?<b>新建</b>:<QuanDeckLogo/>}<button type="button" aria-label="关闭导航" onClick={close}><Icon name="close" size={16}/></button></header>
      <div>{!createOnly&&<>
        {action('首页','home',()=>navigate('home'),page==='home')}
        {action('帮你记','pencil',()=>navigate('notes'),page==='notes')}
        {action('帮你管','check-square',()=>navigate('projects'),page==='projects')}
        {action('工作汇报','chart',report,page==='report')}
        <hr/>
        {action('笔记库','bookmark',actions.library)}
        {action('日程待办','calendar',actions.schedule)}
        {action('我的项目','folder',()=>navigate('projects'),false,String(projects))}
        {action('全部任务','list-bullets',actions.tasks)}
        {action('帮你想','bulb',()=>navigate('ideas'),page==='ideas')}
        {action('帮你盯','clock',()=>navigate('monitor'),page==='monitor')}
        {!!recent.length&&<h3>最近更新</h3>}
        {recent.map(n=><button type="button" key={n.id} title={n.title} onClick={()=>{close();actions.read(n.id)}}>
          <Icon name={n.studio?.kind==='travel'?'map':'pencil'} size={17}/><span>{n.title||'未命名笔记'}</span></button>)}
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
