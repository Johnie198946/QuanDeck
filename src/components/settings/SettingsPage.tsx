import { useId, useLayoutEffect, useRef, useState } from 'react';
import { version as appVersion } from '../../../package.json';
import { settingsSections as sections, type SettingsSection } from '../../data/chat/catalog';
import { useConfiguredAgents } from '../../integration/configuredAgents';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { Icon } from '../ui/Icon';
import { ObsidianLogo } from '../ui/ObsidianLogo';
import { useSurfaceChange } from '../ui/surfaceMotion';
import { AgentApprovalSettings } from './AgentApprovalSettings';
import { AgentSettings } from './AgentSettings';
import { AgentToolkit } from './AgentToolkit';
import { DataSettings } from './DataSettings';
import { ExternalSelectionAccess } from './ExternalSelectionAccess';
import { GoogleMapsSettings } from './GoogleMapsSettings';
import { MarkdownVaultSettings } from './MarkdownVaultSettings';
import { PendingPermissions } from './PendingPermissions';
import { ProfileSettings, NotificationSettings } from './PersonalSettings';
import './settings.css';

function PermissionSettings({ runId }: { runId?: string }) {
  const { snap } = useWorkdeck();
  const { configured } = useConfiguredAgents(snap.agents);
  return <>
    <PendingPermissions focusRunId={runId} />
    <AgentApprovalSettings configuredTools={configured.map(agent => agent.tool)} />
    <ExternalSelectionAccess />
  </>;
}

function validSection(value?: string) {
  return sections.find(item => item.id === value)?.id ?? 'profile';
}

export function SettingsPage({ titleId, initialSection, permissionRunId }: {
  titleId: string;
  initialSection?: string;
  permissionRunId?: string;
}) {
  const id = useId();
  const [compact, setCompact] = useState(() => matchMedia('(max-width: 640px)').matches);
  useLayoutEffect(() => {
    const breakpoint = matchMedia('(max-width: 640px)');
    const sync = () => setCompact(breakpoint.matches);
    breakpoint.addEventListener('change', sync);
    return () => breakpoint.removeEventListener('change', sync);
  }, []);
  const tabs = useRef<HTMLDivElement>(null);
  const [section, setSection] = useState<SettingsSection>(() => validSection(initialSection));
  const [toolAgent,setToolAgent]=useState<string>();
  const index = sections.findIndex(item => item.id === section);
  const panel = useSurfaceChange<HTMLElement>(index, 'panel');

  useLayoutEffect(() => setSection(validSection(initialSection)), [initialSection, permissionRunId]);
  useLayoutEffect(() => {
    if (panel.current) panel.current.scrollTop = 0;
  }, [section, panel]);

  function select(next: number) {
    setSection(sections[next].id);
    tabs.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  }

  return <div className="qd-settings">
    <aside className="qd-settings-sidebar">
      <h1 id={titleId} className="qd-settings-page-title">我的设置</h1>
      <div className="qd-settings-tabs" ref={tabs} role="tablist" aria-label="设置分类" aria-orientation={compact ? 'horizontal' : 'vertical'}
        onKeyDown={event => {
          const step = ['ArrowDown','ArrowRight'].includes(event.key) ? 1 : ['ArrowUp','ArrowLeft'].includes(event.key) ? -1 : 0;
          if (!step && event.key !== 'Home' && event.key !== 'End') return;
          event.preventDefault();
          event.stopPropagation();
          select(event.key === 'Home' ? 0 : event.key === 'End' ? sections.length - 1 : (index + step + sections.length) % sections.length);
        }}>
        {sections.map(item => <button type="button" role="tab" key={item.id} id={id + item.id + '-tab'}
          aria-selected={section === item.id} aria-controls={id + item.id + '-panel'} tabIndex={section === item.id ? 0 : -1}
          className={section === item.id ? 'is-active' : ''} onClick={() => setSection(item.id)}>
          {item.id === 'library' ? <ObsidianLogo size={17}/> : <Icon name={item.icon} size={17} />}
          <span>{item.label}</span>
        </button>)}
      </div>
      <small className="qd-settings-version">QuanDeck {appVersion}</small>
    </aside>
    <div className="qd-settings-body">
      <h2>{sections[index].label}</h2>
      {sections.map(item => <section ref={section === item.id ? panel : undefined} key={item.id}
        className="qd-settings-panel" role="tabpanel" tabIndex={0} id={id + item.id + '-panel'}
        aria-labelledby={id + item.id + '-tab'} hidden={section !== item.id}>
        {item.id === 'profile' && <ProfileSettings/>}
        {item.id === section && <>
          {section === 'agents' && <AgentSettings onPermissions={() => select(sections.findIndex(tab => tab.id === 'permissions'))} />}
          {section === 'toolkit' && <AgentToolkit selected={toolAgent} setSelected={setToolAgent}
            onAgents={() => select(sections.findIndex(tab => tab.id === 'agents'))}
            onPermissions={() => select(sections.findIndex(tab => tab.id === 'permissions'))}/>}
          {section === 'permissions' && <PermissionSettings runId={permissionRunId} />}
          {section === 'library' && <MarkdownVaultSettings/>}
          {section === 'maps' && <GoogleMapsSettings/>}
          {section === 'notifications' && <NotificationSettings/>}
          {section === 'data' && <DataSettings/>}
        </>}
      </section>)}
    </div>
  </div>;
}
