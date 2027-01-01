import { readProjectById } from '../data/projectUpdates';
import { forgetProductReminders } from '../data/productAttention';
import { removeProjectReviewDrafts } from '../../ui/workbench/reviewDrafts';
import { closeDeletionSession, deletionIssues } from '../data/deletion';
import { mutateKnowledge } from '../data/knowledgeStore';
import type { RuntimeCommands } from '../data/runtimeContracts';
import { pruneTaskWorkbenchLinks } from '../data/workbenchTaskBrief';
import { desktopHost } from '../integration/desktop';
import { readPreferences, saveReviewedPreferences } from './preferences';
import { useWorkdeck } from './WorkdeckContext';

export interface ProjectDeletionPlan {
  projectId: string;
  token: string;
  projectName: string;
  backupCount: number;
}

export function projectDeletionWarning(plan: ProjectDeletionPlan) {
  const backup = plan.backupCount ? `同时清除 ${plan.backupCount} 份登记备份中的项目数据。` : '';
  return `将停止执行，删除项目任务、专属日程、运行记录、成果和托管附件。${backup}此操作无法撤销。`;
}

/** Both the inline controls and dialogs commit the exact scope that was reviewed. */
export function useWorkDeletion() {
  const { api, toast, refreshProjects } = useWorkdeck();
  const refresh = () => refreshProjects().catch(() => toast('已删除，项目列表暂未刷新', 'error'));

  async function previewProject(projectId: string): Promise<ProjectDeletionPlan> {
    const host = desktopHost();
    if (!host?.previewProjectDeletion || !host.deleteProjectPermanently)
      throw Error('请在更新后的桌面版中删除项目');
    return { ...await host.previewProjectDeletion(projectId), projectId };
  }

  async function deleteProject(plan: ProjectDeletionPlan) {
    const host = desktopHost();
    if (!host?.deleteProjectPermanently) throw Error('请在更新后的桌面版中删除项目');
    const result = await host.deleteProjectPermanently(plan.projectId, plan.token);
    if (!result) return false;
    if (!result.erasedProjectIds.includes(plan.projectId)) throw Error('未收到项目删除确认，请刷新后核对');
    try { forgetProductReminders(plan.projectId); }
    catch { toast('项目已删除，提醒设置暂未清理', 'error'); }
    try { removeProjectReviewDrafts(plan.projectId); }
    catch { toast('项目已删除，本机审阅草稿暂未清理', 'error'); }
    const { pinnedOutcomes } = readPreferences();
    if (pinnedOutcomes?.includes(plan.projectId)) {
      await saveReviewedPreferences({pinnedOutcomes: pinnedOutcomes.filter(id => id !== plan.projectId)}, {pinnedOutcomes})
        .catch(() => toast('项目已删除，置顶设置暂未更新', 'error'));
    }
    toast(result.restartRequired ? '项目已删除，正在重新打开工作台' : '项目已删除');
    if (!result.restartRequired) await refresh();
    return true;
  }

  async function settleExecution(projectId: string, taskId: string, workItemId?: string) {
    const snapshot = await readProjectById(api, projectId);
    if (!snapshot) return;
    const ids = workItemId ? new Set([workItemId]) : undefined;
    if (ids) {
      const items = Object.values(snapshot.orchestrations?.[taskId]?.items ?? {});
      for (const id of ids) for (const item of items) if (item.parentTaskId === id) ids.add(item.id);
    }
    const runtime = api as typeof api & Partial<RuntimeCommands>;
    for (const issue of deletionIssues(snapshot, taskId, ids)) {
      if (issue.planId) await api.setPlanTimer(issue.planId, false, projectId);
      else if (issue.sessionId && issue.canClose && runtime.controlSession) {
        const result = await closeDeletionSession({ listProjects: () => api.listProjects(), controlSession: (id, action) => runtime.controlSession!(id, action) }, projectId, issue.sessionId);
        if (!result.ok) throw new Error(result.message || '等待执行结束后再删除。');
      }
    }
    return {snapshot, taskId, items:ids};
  }

  async function deleteTask(projectId: string, taskId: string, workItemId?: string) {
    const target = await settleExecution(projectId, taskId, workItemId);
    const result = await api.deleteTask(taskId, projectId, workItemId);
    if (!result.ok) throw Error(result.message || '删除失败，请重试');
    // A failure after commit must never invite a second destructive command.
    if (target) {
      try { forgetProductReminders(projectId, target); }
      catch { toast('任务已删除，提醒设置暂未清理', 'error'); }
    }
    if (!desktopHost()) {
      try {
        const projects = [...await api.listProjects(), ...await api.listArchivedProjects()];
        const snapshot = projects.find(project => project.project.id === projectId);
        if (snapshot) await mutateKnowledge(library => {
          pruneTaskWorkbenchLinks(library, snapshot, taskId, workItemId, projects);
        });
      } catch { toast('任务已删除，笔记中的关联暂未清理', 'error'); }
    }
    toast(workItemId ? '子任务已删除' : '任务已删除');
    await refresh();
  }

  return { previewProject, deleteProject, deleteTask };
}
