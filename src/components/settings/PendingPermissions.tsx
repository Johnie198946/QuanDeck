import { LoadingState } from '../ui/LoadingState';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { desktopHost, type RuntimeRequest, type RuntimeRunView } from '../../integration/desktop';
import type { RuntimeCommands } from '../../data/runtimeContracts';
import type { Snapshot } from '../../data/types';
import { RuntimeRequests } from '../runtime/RuntimeRequests';

type PendingRun = {
  runId: string; tool?: string; title: string; project?: string; sessionId?: string; requests: RuntimeRequest[];
};

function projectPermissions(projects: Snapshot[]): PendingRun[] {
  const runs = new Map<string, PendingRun>();
  for (const snapshot of projects) {
    if (snapshot.project.deletedAt) continue;
    for (const session of Object.values(snapshot.sessions)) {
      const rt = session.runtime;
      if (!rt?.runId || rt.projectId !== snapshot.project.id || session.linkedAsHistory ||
        !['waiting_permission','waiting_reply','running','pending','queued'].includes(session.status) ||
        (session.taskId && snapshot.tasks[session.taskId]?.manualClosure)) continue;
      const requests = Object.values(rt.requests ?? (rt.request ? { [rt.request.id]:rt.request } : {})).filter(request => request.kind === 'permission');
      if (requests.length) runs.set(rt.runId, { runId:rt.runId, sessionId:session.id, tool:rt.connection.tool,
        title:snapshot.tasks[rt.taskId]?.title || session.title, project:snapshot.project.name, requests });
    }
  }
  return [...runs.values()];
}

function PermissionGroup({ group, focus, refresh }: { group: PendingRun; focus: boolean; refresh: () => void }) {
  const { api, refreshProjects } = useWorkdeck();
  const section = useRef<HTMLElement>(null);
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [handled, setHandled] = useState<string[]>([]);
  const visible = group.requests.filter(request => !handled.includes(request.token || request.id));
  useEffect(() => {
    if (focus) section.current?.focus({preventScroll: false});
  }, [focus, group.runId]);
  async function reply(action: string, payload?: unknown) {
    const data = payload as { requestId?: string; requestToken?: string };
    const request = visible.find(r => r.id === data.requestId && r.token === data.requestToken);
    if (lock.current || action !== 'reply' || !request) return false;
    lock.current = true; setBusy(true); setError('');
    try {
      const host = desktopHost();
      const controls = api as Partial<RuntimeCommands>;
      const result = host?.controlRun ? await host.controlRun(group.runId, 'reply', data) :
        group.sessionId ? await controls.controlSession?.(group.sessionId, 'reply', data) : undefined;
      if (!result?.ok) throw Error(result?.message || '授权决定未送达，请重试。');
      setHandled(previous => [...previous, request.token || request.id]);
      refresh();
      void refreshProjects().catch(() => {});
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '授权决定未送达，请重试。');
      refresh();
      return false;
    } finally { lock.current = false; setBusy(false); }
  }
  if (!visible.length) return null;
  return <article ref={section} tabIndex={-1} className="qd-permission-group" aria-label={group.title}>
    <header><strong>{group.title}</strong>{group.project && <small>{group.project}</small>}</header>
    <RuntimeRequests inPermissionSettings compact inline requests={visible} runId={group.runId} tool={group.tool} busy={busy} onControl={reply}/>
    {error && <p className="qd-inline-error" role="alert">{error}</p>}
  </article>;
}

export function PendingPermissions({ focusRunId }: { focusRunId?: string }) {
  const { snap, projectSnapshots } = useWorkdeck();
  const host = desktopHost();
  const native = !!host?.listPendingPermissionRuns;
  const [live, setLive] = useState<RuntimeRunView[]>();
  const [error, setError] = useState('');
  const sequence = useRef(0);
  const refresh = useCallback(async () => {
    if (!host?.listPendingPermissionRuns) return;
    const token = ++sequence.current;
    try {
      const rows = await host.listPendingPermissionRuns();
      if (token === sequence.current) { setLive(rows); setError(''); }
    } catch {
      if (token === sequence.current) { setLive(undefined); setError('暂时无法读取待授权操作。'); }
    }
  }, [host]);
  useEffect(() => {
    if (!native) return;
    const stop = host?.onRunEvent?.(() => { void refresh(); });
    void refresh();
    return () => { ++sequence.current; stop?.(); };
  }, [host, native, refresh]);
  const groups = useMemo(() => {
    const projects = [snap, ...projectSnapshots.filter(other => other.project.id !== snap.project.id)];
    const data: PendingRun[] = native ? (live ?? []).flatMap(run => {
      const requests = (run.pendingPermissions ?? []).filter(request => request.kind === 'permission');
      if (!requests.length) return [];
      const project = projects.find(item => item.project.id === run.projectId);
      const title = (run.taskId && project?.tasks[run.taskId]?.title) || run.title || 'Agent 会话';
      return [{ runId: run.runId, tool: run.tool, title, project:project?.project.name, requests }];
    }) : projectPermissions(projects);
    return data.sort((a,b) => Number(b.runId === focusRunId) - Number(a.runId === focusRunId));
  }, [snap, projectSnapshots, native, live, focusRunId]);

  return <section className="qd-pending-permissions" aria-label="待授权操作">
    <h3>待授权操作</h3>
    {error ? <p role="alert">{error} <button type="button" className="qd-link" onClick={() => void refresh()}>重试</button></p> :
      native && !live ? <LoadingState size="inline">正在读取待授权操作</LoadingState> : !groups.length && <p role="status">当前没有待授权的操作。</p>}
    {groups.map(group => <PermissionGroup key={group.runId} group={group} focus={group.runId === focusRunId} refresh={() => void refresh()} />)}
  </section>;
}
