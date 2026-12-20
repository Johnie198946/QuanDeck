import {WorkspaceDrawer,type DeskActions} from '../../../ui/workbench/WorkspaceDrawer';
import {ObsidianLogo} from '../ui/ObsidianLogo';
import { useEffect, useState } from 'react';
import { usePreferences } from '../../state/preferences';
import { QuanDeckLogo } from '../brand/QuanDeckLogo';
import { NavigationGlyph } from './NavigationGlyph';
import {useWorkspaceChat} from '../chat/context';
import {settingsSections} from '../../data/chat/catalog';
import { Icon, type IconName } from '../ui/Icon';
import { RunningRailActivity } from './RunningRailActivity';
import type { Snapshot } from '../../data/types';
import './product-shell.css';

export type MainPage = 'home' | 'notes' | 'ideas' | 'projects' | 'monitor' | 'search';

const navigation: { page: MainPage; label: string; icon: IconName }[] = [
  { page: 'home', label: '首页', icon: 'home' },
  { page: 'notes', label: '帮你记', icon: 'pencil' },
  { page: 'ideas', label: '帮你想', icon: 'bulb' },
  { page: 'projects', label: '帮你管', icon: 'check-square' },
  { page: 'monitor', label: '帮你盯', icon: 'clock' },
  { page: 'search', label: '帮你找', icon: 'search' },
];

type NavigationProps = { page: MainPage; onNavigate: (page: MainPage) => void };

export function ProductNavigation({ actions, page, onOpenTask, onNavigate, onSettings, onOpenReport, reportOpen, projects, offline, projectAttentionCount=0 }: NavigationProps & {
  actions:DeskActions;
  onSettings: (section?:string) => void;
  onOpenTask:(projectId:string,taskId:string,itemId?:string)=>void;
  onOpenReport: () => void;
  reportOpen: boolean;
  projects: Snapshot[];
  projectAttentionCount?:number;
  offline: boolean;
}) {
  const { preferences } = usePreferences();
  const workbench = document.documentElement.dataset.workbench === 'desktop';
  const chat=useWorkspaceChat();
  const [drawer,show]=useState<'nav'|'add'>();
  const dock = workbench ? { 'data-dock': 'start', 'data-qd-press': 'off' } : {};
  const reportButton=<button {...dock} className="qd-rail-report" type="button" data-work-report-nav data-activity-control="action.report"
        aria-current={reportOpen ? 'page' : undefined} aria-label="工作汇报" title={workbench?undefined:"工作汇报"} onClick={onOpenReport}>{workbench&&<Icon name="chart" size={19}/>}<span>工作汇报</span></button>;
  return <aside className="qd-product-navigation">
    <button {...dock} aria-expanded={workbench?drawer==="nav":undefined} className="qd-product-brand" type="button" onClick={() => workbench?show('nav'):onNavigate('home')} aria-label={workbench?'展开导航':'QuanDeck 首页'} title={workbench?undefined:'首页'}><QuanDeckLogo compact={workbench}/></button>
    <nav aria-label="主导航">
      {navigation.filter(item => !workbench || (['home','notes','projects'].includes(item.page)||item.page===page)).map(item => <button {...dock} type="button" key={item.page} data-activity-control={'nav.'+item.page} aria-label={item.label} title={workbench?undefined:item.label} aria-current={page === item.page && !reportOpen ? 'page' : undefined}
        aria-description={item.page==='projects' && projectAttentionCount>0 ? projectAttentionCount+' 项提醒' : undefined} onClick={() => onNavigate(item.page)}>
        <span className="qd-nav-glyph">
          <NavigationGlyph name={item.icon} current={!workbench && page === item.page && !reportOpen}/>
        </span><span>{item.label}</span>
        {item.page==='projects' && projectAttentionCount>0 && <span className="qd-nav-badge" aria-hidden="true">{projectAttentionCount>99?'99+':projectAttentionCount}</span>}
      </button>)}
      {chat&&<button {...dock} type="button" className="qd-chat-open" aria-label="Chat" title={workbench?undefined:'Chat'} aria-haspopup="dialog" aria-keyshortcuts="Meta+J Control+J" onClick={()=>chat.open()}>
        <span className="qd-nav-glyph"><Icon name="message" size={20}/></span><span>Chat</span>
      </button>}
    </nav>
    {workbench && <>{reportButton}<hr className="qr-rail-line"/><button {...dock} aria-expanded={drawer==="add"} type="button" className="qr-rail-new" aria-label="新建" onClick={()=>show('add')}>
      <Icon name="add-square" size={19}/><span>新建</span></button>
      {drawer&&<WorkspaceDrawer page={reportOpen?'report':page} createOnly={drawer==='add'} actions={actions} navigate={onNavigate} report={onOpenReport}
        name={preferences.name} settings={()=>onSettings()} close={()=>show(undefined)} projects={projects.filter(p=>!p.project.deletedAt).length}/>}
    </>}
    <div className="qd-rail-footer">
      {!offline && <RunningRailActivity projects={projects} onOpenTask={onOpenTask} onOpen={()=>onNavigate('monitor')}/>}
      {!workbench && reportButton}
      <button {...dock} data-dock={workbench?"end":undefined} className="qd-product-settings" type="button" popoverTarget={workbench?"qd-account-menu":undefined} onClick={workbench?undefined:()=>onSettings()} aria-haspopup={workbench?"true":"dialog"} aria-label="设置" title={workbench?undefined:"个人资料与设置"}>
        <span className="qd-product-avatar" aria-hidden="true">
          {preferences.avatar ? <img alt="" src={preferences.avatar} /> : Array.from(preferences.name)[0] || '我'}
        </span>
        <span className="qd-profile-label"><strong>{preferences.name || '我'}</strong><small>个人设置</small></span>
        <span className="qd-account-more" aria-hidden="true">···</span>
      </button>
      {workbench && <div id="qd-account-menu" className="qd-account-menu" popover="auto" aria-label="工作台设置">
        {settingsSections.map(({id,icon,label})=><button type="button" key={id} onClick={e=>{e.currentTarget.parentElement?.hidePopover();onSettings(id);}}>{id==='library'?<ObsidianLogo size={16}/>:<Icon name={icon} size={15}/>}{label}</button>)}
      </div>}
    </div>
  </aside>;
}

export function TopBar({ page, onSearch, onMonitor, attentionCount, children }: {
  page: MainPage;
  onSearch: (query: string) => void;
  onMonitor: () => void;
  attentionCount: number;
  children?: React.ReactNode;
}) {
  const current = navigation.find(item => item.page === page)!;
  const modifier = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';
  const [query, setQuery] = useState('');
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k') return;
      event.preventDefault();
      onSearch('');
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [onSearch]);
  return <header className="qd-product-top">
    <div className="qd-product-top-context">
      {page === 'notes' ? <h1>帮你记</h1> : <><Icon name={current.icon} size={15} /><span>{current.label}</span></>}
      {children && <><Icon name="chevron-right" size={13} /><strong>{children}</strong></>}
    </div>
    {page !== 'search' && <form role="search" className="qd-product-quick-search" onSubmit={event => {
      event.preventDefault();
      onSearch(query.trim());
      setQuery('');
    }}>
      <Icon name="search" size={16} />
      <input aria-label="全局搜索" placeholder="搜索项目、任务、知识…" type="search" value={query} maxLength={200} onChange={event => setQuery(event.target.value)} />
      {query.trim() ? <button type="submit" aria-label="搜索"><Icon name="arrow-right" size={16} /></button>
        : <kbd aria-hidden="true">{modifier} K</kbd>}
    </form>}
    <button className="qd-product-bell" type="button" onClick={onMonitor} aria-label={'任务提醒，' + attentionCount + ' 项需要处理'} title="查看任务提醒">
      <Icon name="bell" size={21} />{attentionCount > 0 && <span aria-hidden="true">{attentionCount}</span>}
    </button>
  </header>;
}
