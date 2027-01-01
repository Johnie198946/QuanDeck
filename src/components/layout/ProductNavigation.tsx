import { ProjectInboxIndex } from '../../../ui/workbench/DeferredProjects';
import { prepareDirectory } from '../knowledge/DeferredNoteViews';
import {openDeskPage,WorkspaceDrawer,type DeskActions} from '../../../ui/workbench/WorkspaceDrawer';
import {useOpenConversation,useOpenTemporary} from '../chat/ConversationAccess';
import {ObsidianLogo} from '../ui/ObsidianLogo';
import { useState } from 'react';
import { settingsSections } from '../../data/chat/catalog';
import { usePreferences } from '../../state/preferences';
import { QuanDeckLogo } from '../brand/QuanDeckLogo';
import { NavigationGlyph } from './NavigationGlyph';
import { Icon, type IconName } from '../ui/Icon';
import { RunningRailActivity, type OpenRunningTask } from './RunningRailActivity';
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

const preparePage: Partial<Record<MainPage, typeof prepareDirectory>> = { notes: prepareDirectory, projects: ProjectInboxIndex.prepare };

type NavigationProps = { page: MainPage; onNavigate: (page: MainPage) => void };

export function ProductNavigation({ actions, page, onOpenTask, onNavigate, onSettings, onOpenReport, reportOpen, projects, offline, projectAttentionCount=0 }: NavigationProps & {
  actions:DeskActions;
  onSettings: (section?:string) => void;
  onOpenTask: OpenRunningTask;
  onOpenReport: () => void;
  reportOpen: boolean;
  projects: Snapshot[];
  projectAttentionCount?:number;
  offline: boolean;
}) {
  const { preferences } = usePreferences();
  const enter=useOpenConversation();
  const ask=useOpenTemporary();
  const [drawer,show]=useState<'nav'|'add'>();
  const dock = { 'data-dock': 'start', 'data-qd-press': 'off' };
  const reportButton=<button {...dock} className="qd-rail-report" type="button" data-work-report-nav data-activity-control="action.report"
        aria-current={reportOpen ? 'page' : undefined} aria-label="工作汇报" onClick={onOpenReport}><Icon name="chart" size={19}/><span>工作汇报</span></button>;
  return <aside className="qd-product-navigation">
    <button {...dock} aria-expanded={drawer==="nav"} className="qd-product-brand" type="button" onClick={() => show('nav')} aria-label="展开导航"><QuanDeckLogo compact/></button>
    <nav aria-label="主导航">
      {navigation.filter(item => (['home','notes','projects'].includes(item.page)||item.page===page)).map(item => <button {...dock} {...preparePage[item.page]} type="button" key={item.page} data-activity-control={'nav.'+item.page} aria-label={item.label} aria-current={page === item.page && !reportOpen ? 'page' : undefined}
        aria-description={item.page==='projects' && projectAttentionCount>0 ? projectAttentionCount+' 项提醒' : undefined}
        onClick={event=>openDeskPage(()=>onNavigate(item.page),event.detail===0)}>
        <span className="qd-nav-glyph">
          <NavigationGlyph name={item.icon} current={false}/>
        </span><span>{item.label}</span>
        {item.page==='projects' && projectAttentionCount>0 && <span className="qd-nav-badge" aria-hidden="true">{projectAttentionCount>99?'99+':projectAttentionCount}</span>}
      </button>)}
    </nav>
    <>{reportButton}<hr className="qr-rail-line"/>
      {enter&&<button {...dock} type="button" className="qr-rail-conversation" aria-label="打开对话"
        aria-keyshortcuts="Meta+J Control+J" title="打开对话 · ⌘ / Ctrl + J" onClick={enter}>
        <Icon name="message" size={19}/><span>打开对话</span>
      </button>}
      {ask&&<button {...dock} type="button" className="qr-rail-conversation" aria-label="临时问问"
        aria-keyshortcuts="Meta+Shift+J Control+Shift+J" title="临时问问 · ⌘ / Ctrl + Shift + J" onClick={()=>ask()}>
        <Icon name="message-question" size={19}/><span>临时问问</span>
      </button>}
      <button {...dock} aria-expanded={drawer==="add"} type="button" className="qr-rail-new" aria-label="新建" onClick={()=>show('add')}>
      <Icon name="add-square" size={19}/><span>新建</span></button>
      {drawer&&<WorkspaceDrawer page={reportOpen?'report':page} createOnly={drawer==='add'} actions={actions} navigate={onNavigate} report={onOpenReport}
        name={preferences.name} settings={()=>onSettings()} close={()=>show(undefined)} projects={projects.filter(p=>!p.project.deletedAt).length}/>}
    </>
    <div className="qd-rail-footer">
      {!offline && <RunningRailActivity projects={projects} onOpenTask={onOpenTask} onOpen={()=>onNavigate('monitor')}/>}
      <button {...dock} data-dock="end" className="qd-product-settings" type="button" popoverTarget="qd-account-menu" aria-haspopup="true" aria-label="设置">
        <span className="qd-product-avatar" aria-hidden="true">
          {preferences.avatar ? <img alt="" src={preferences.avatar} /> : Array.from(preferences.name)[0] || '我'}
        </span>
        <span className="qd-profile-label"><strong>{preferences.name || '我'}</strong><small>个人设置</small></span>
        <span className="qd-account-more" aria-hidden="true">···</span>
      </button>
      <div id="qd-account-menu" className="qd-account-menu" popover="auto" aria-label="工作台设置">
        {settingsSections.map(({id, icon, label}) => <button type="button" key={id} onClick={event => {
          event.currentTarget.parentElement?.hidePopover();
          event.currentTarget.closest('aside')?.querySelector<HTMLButtonElement>('.qd-product-settings')?.focus({preventScroll:true});
          onSettings(id);
        }}>{id === 'library' ? <ObsidianLogo size={16}/> : <Icon name={icon} size={15}/>}{label}</button>)}
      </div>
    </div>
  </aside>;
}
