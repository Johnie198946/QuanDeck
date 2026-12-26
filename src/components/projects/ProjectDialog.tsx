import {projectCoverColors as colors,projectFolderColor} from '../../../ui/workbench/projectCoverColors';
import {ProjectFolder} from '../../../ui/workbench/ProjectSignals';
import {ProjectPurpose} from './ProjectPurpose';
import {suggestOutcomeTemplate} from '../../data/outcomeNoteTemplate';
import { projectGoal } from '../../data/projectGoal';
import { useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { DialogCloseButton, ModalDialog } from '../ui/ModalDialog';
import { Icon } from '../ui/Icon';
import './projects.css';
import { desktopHost } from '../../integration/desktop';
import { getConfiguredAgents } from '../../integration/configuredAgents';
import { reusableAgentProfiles } from '../../integration/agentProfiles';
import { ArchiveProjectButton, DeleteProjectButton } from './ProjectLifecycle';
import { useProjectFolder } from '../settings/ProjectFolderSettings';
import { DiscussionSourceDirectory } from './DiscussionSourceDirectory';
import { ProjectMemoryButton } from './ProjectMemoryDialog';

export function ProjectDialog({ projectId, initialName, initialGoal, initialDeadline, initialOwner, requestId, onClose, onSaved }: {
  projectId?:string;initialName?:string;initialGoal?:string;initialDeadline?:string;initialOwner?:string;requestId?:string;
  onClose:()=>void;onSaved:(created:boolean,id?:string)=>void;
}) {
  const { api, snap, projectSnapshots, refreshProjects, toast } = useWorkdeck();
  const project = projectSnapshots.find(item => item.project.id === projectId)?.project ?? (snap.project.id === projectId ? snap.project : undefined);
  const [template,setTemplate]=useState(project?.outcomeNoteTemplate);
  const [name, setName] = useState(initialName ?? project?.name ?? '');
  const [goalEdit,setGoalEdit]=useState<{text:string;revision:number}|undefined>(initialGoal?{text:initialGoal,revision:project?.goalRevision??0}:undefined);
  const description=goalEdit?.text??(project ? projectGoal(project).goal : '');
  const [deadline,setDeadline]=useState(initialDeadline??project?.deadline??'');
  const [ownerName,setOwnerName]=useState(initialOwner??project?.ownerName??'');
  const [color, setColor] = useState(project?.color ?? colors[0].value);
  const folderColor=projectId?projectFolderColor(projectId,color):color;
  const host = desktopHost();
  const current = projectSnapshots.find(item => item.project.id === projectId) ?? (snap.project.id === projectId ? snap : undefined);
  const folder = useProjectFolder(projectId);
  const fixedPath = project?.workspacePath ?? Object.values(current?.runtimeConnections ?? {})[0]?.projectPath;
  const [workspacePath, setWorkspacePath] = useState(fixedPath ?? '');
  const configured = reusableAgentProfiles(getConfiguredAgents());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault(); if (!name.trim() || busy) return;
    setBusy(true); setError('');
    try {
      if(requestId&&(name.length>60||description.length>500||ownerName.length>40))throw Error('请将名称、目标和负责人分别控制在 60、500 和 40 字以内。');
      const input = { ...((!projectId||template!==project?.outcomeNoteTemplate)&&
        {outcomeNoteTemplate:template??suggestOutcomeTemplate(name,description)??(projectId?'notebook':undefined)}), name: name.trim(), ...(goalEdit && {description: description.trim(), goalSource:'human' as const,
        ...(projectId && {expectedGoalRevision:goalEdit.revision})}), color, deadline, ownerName:ownerName.trim(), ...(host && !fixedPath && workspacePath.trim() ? {workspacePath:workspacePath.trim()} : {}) };
      const result = projectId ? await api.updateProject(projectId, input) : await api.createProject({...input,...requestId&&{requestId}});
      if (!result.ok) throw new Error(result.message || '项目保存失败');
      await refreshProjects(); if (result.message) toast(result.message); onSaved(!projectId,projectId||('projectId' in result?String(result.projectId||''):undefined)); onClose();
    } catch (error) { setError(error instanceof Error ? error.message : '项目保存失败'); } finally { setBusy(false); }
  };
  return createPortal(<ModalDialog className="qd-project-dialog" aria-labelledby="qd-project-dialog-title" busy={busy} onDismiss={onClose}>
    <form onSubmit={submit}>
      <header><div><span className="qd-project-dialog-icon"><ProjectFolder id={projectId??name} color={folderColor}/></span><h1 id="qd-project-dialog-title">{projectId ? '项目设置' : '开始一个新项目'}</h1></div><DialogCloseButton className="qd-icon-btn" label="关闭项目设置" size={19} disabled={busy} onClick={onClose}/></header>
      <div className="qd-project-body">
      <label htmlFor="qd-project-name">项目名称</label><input autoFocus id="qd-project-name" maxLength={requestId?60:80} placeholder="例如，春季新品发布" value={name} onChange={event => setName(event.target.value)} required />
      <label htmlFor="qd-project-description">项目目标 <small>选填</small></label><textarea id="qd-project-description" maxLength={requestId?500:2000} rows={2} placeholder="写下目标，让任务围绕它展开" value={description} onChange={event => setGoalEdit({text:event.target.value,revision:goalEdit?.revision??project?.goalRevision??0})} />
      <ProjectPurpose name={name} goal={description} value={template} onChange={setTemplate} disabled={busy}/>
      {projectId && <div className="qd-project-fields"><div><label htmlFor="qd-project-deadline">截止日期</label><input id="qd-project-deadline" type="date" value={deadline} onChange={event=>setDeadline(event.target.value)} /></div><div><label htmlFor="qd-project-owner">负责人</label><input id="qd-project-owner" value={ownerName} maxLength={40} onChange={event=>setOwnerName(event.target.value)} /></div></div>}
      {host && <section className="qd-project-workspace">
        {folder?.location?.directory && <>
          <label htmlFor="qd-files-directory">项目文件夹</label>
          <div className="qd-project-directory">
            <input id="qd-files-directory" readOnly value={folder.location.directory} title={folder.location.directory}/>
            <button type="button" className="qd-btn" onClick={()=>void host.projectFolder?.('open',projectId)
              .catch(()=>setError('无法打开项目文件夹，请到「我的设置 → 数据管理」检查保存位置。'))}>打开文件夹</button>
          </div>
        </>}
        {folder?.issue && <p role="alert">{folder.issue}</p>}
        <p>在「我的设置 → 数据管理」选择保存位置。项目改名后，新文件存入新名称的文件夹，旧文件保留在原处。</p>
        {!(fixedPath && folder?.location?.automatic) && <>
        <label htmlFor="qd-project-directory">任务工作目录</label>
        <div className="qd-project-directory"><input id="qd-project-directory" value={workspacePath} readOnly={!!fixedPath} disabled={busy} placeholder="默认使用项目文件夹，可指定已有源码目录" onChange={event => setWorkspacePath(event.target.value)} /><button type="button" className="qd-btn" disabled={busy || !!fixedPath} onClick={async()=>{try{const directory=await host.chooseDirectory();if(directory)setWorkspacePath(directory);}catch{setError('无法打开文件夹选择器，请填写完整路径');}}}>选择文件夹</button></div>
        </>}
        <p>{configured.profiles.length ? `复用已配置的 ${configured.profiles.map(profile=>profile.displayName || profile.tool).join('、')}，无需再次配置。` : '尚未设置应用 Agent，可先建立项目，再统一配置。'}</p>
        {configured.conflicts.length > 0 && <p role="status">部分 Agent 有多套旧配置，请在 Agent 设置中保存应用默认配置，完成后所有项目的新执行都会使用该配置。</p>}
        {project?.workspaceIssues?.length ? <div role="status"><p>项目已经保存，以下连接待恢复：</p><ul>{project.workspaceIssues.map(issue=><li key={issue}>{issue}</li>)}</ul><p>修改应用 Agent 配置后，下一次任务或讨论会自动重试连接。</p></div> : null}
      </section>}
      {projectId && <DiscussionSourceDirectory key={projectId} projectId={projectId}/>}
      <fieldset><legend>项目颜色</legend><div className="qd-project-colors">{colors.map(item => <button type="button" key={item.value} aria-label={item.name} aria-pressed={folderColor === item.value} style={{background:item.value}} onClick={() => setColor(item.value)}>{folderColor === item.value && <Icon name="check" size={16} />}</button>)}</div></fieldset>
      {projectId && current && <section className="qd-project-lifecycle" aria-label="项目记忆与管理"><ProjectMemoryButton snapshot={current} /><div><ArchiveProjectButton projectId={projectId} title={project?.name ?? name} onArchived={onClose} /><DeleteProjectButton projectId={projectId} title={project?.name ?? name} label onDeleted={onClose} /></div></section>}
      </div>
      {error && <p role="alert" className="qd-project-form-error">{error}</p>}
      <footer><button type="button" className="qd-btn ghost" disabled={busy} onClick={onClose}>取消</button><button type="submit" className="qd-btn primary" disabled={!name.trim() || busy}>{busy ? '保存中…' : projectId ? '保存修改' : '创建项目'}<Icon name="arrow-right" size={15} /></button></footer>
    </form>
  </ModalDialog>, document.body);
}
