import { TOOL_LABELS, type ConnectionInput } from './contracts';

export interface AgentProfileRecord extends ConnectionInput { scope?: 'application'; connectionId?: string; capabilities?:Record<string,boolean> }
/** Read legacy records without choosing conflicting profiles. Explicit application profiles take precedence. */
export function reusableAgentProfiles(value: unknown) {
  const records: AgentProfileRecord[] = Array.isArray(value) ? value.filter(record => record && Object.prototype.hasOwnProperty.call(TOOL_LABELS, record.tool) && typeof record.projectPath === 'string' && (!record.agentId || typeof record.agentId === 'string')) : [];
  const profiles: AgentProfileRecord[] = [], conflicts: string[] = [];
  const signature = (record: AgentProfileRecord) => JSON.stringify([record.tool, record.binary || '', record.nodePath || '', !!record.codexSystemProxy, record.provider || '', record.model || '', record.dshModelSource?.profile || '', record.dshModelSource?.revision || '']);
  const groups = new Map<string, AgentProfileRecord[]>();
  for (const record of records) {
    const id = record.agentId || record.tool;
    const group = groups.get(id);
    if (group) group.push(record);
    else groups.set(id, [record]);
  }
  for (const [id, group] of groups) {
    const explicit = group.filter(record => record.scope === 'application');
    const candidates = explicit.length ? explicit : group;
    if (candidates.length > 1 && new Set(candidates.map(signature)).size > 1) conflicts.push(id);
    else profiles.push(candidates[0]);
  }
  return { profiles, conflicts };
}

/** UI labels share the backend selector, so legacy compatibility never implies a required reconfiguration. */
export function applicationAgentProfiles(records: unknown) {
  const {profiles, conflicts} = reusableAgentProfiles(records);
  const labels = new Map<string, string>();
  for (const profile of profiles) {
    labels.set(profile.agentId || profile.tool, profile.scope === 'application'
      ? '所有项目共享 · 新执行使用' : '所有项目共享 · 已兼容旧配置');
  }
  for (const id of conflicts) labels.set(id, '配置冲突 · 需选择一次应用配置');
  return {profiles, labelFor: (id: string) => labels.get(id) ?? '尚未配置应用 Agent'};
}

/** Read-only legacy/browser hints; native starts resolve current application settings before using a transport. */
export function projectDiscussionConnections(input: {
  agentId: string; tool?: import('./contracts').ToolId; workspacePath?: string;
  binding?: import('../data/runtimeContracts').RuntimeConnectionBinding;
  configured: AgentProfileRecord[]; tested: import('./contracts').ConnectionTest[]; native: boolean;
}): {connectionId: string; projectPath:string; tool:import('./contracts').ToolId; capabilities?:import('./contracts').ConnectionTest['capabilities']}[] {
  if (input.binding) return [input.binding];
  if (!input.tool) return [];
  const inScope=(record:AgentProfileRecord) => record.tool === input.tool && (record.agentId || record.tool) === input.agentId && (!input.workspacePath || record.projectPath === input.workspacePath);
  const validationIds=new Set(input.configured.filter(record=>record.scope==='application').map(record=>record.connectionId));
  const validationPaths=new Set(input.configured.filter(record=>record.scope==='application').map(record=>record.projectPath));
  if(input.tool==='workbuddy' && input.native) return input.configured.filter(record=>record.scope!=='application' && inScope(record) && !!record.connectionId).map(record=>({connectionId:record.connectionId!,projectPath:record.projectPath,tool:record.tool}));
  return input.tested.filter(record=>inScope(record) && record.discussionOpen && record.connectionId && !validationIds.has(record.connectionId) && !validationPaths.has(record.projectPath)).map(record=>({...record,connectionId:record.connectionId!}));
}

/** A verified global profile can be preflighted in any project, including old receipts without cached capabilities. */
export function canAttemptAgentDispatch(profile:AgentProfileRecord|undefined, binding?:import('../data/runtimeContracts').RuntimeConnectionBinding, tested?:import('./contracts').ConnectionTest) {
  if(profile) {
    if (!profile.connectionId || (tested && tested.status !== 'ready')) return false;
    const capability = tested?.capabilities?.dispatch ?? profile.capabilities?.dispatch;
    if (capability !== undefined) return capability;
    // Older WorkBuddy profiles were issued solely for opening the desktop client.
    return profile.tool === 'workbuddy' ? binding?.capabilities?.dispatch === true : true;
  }
  return binding?.capabilities?.dispatch===true;
}

type LiveConnection = Pick<import('./contracts').ManagedConnection,'connectionId'|'agentId'|'tool'|'capabilities'|'health'>;

/** A project can keep directory bindings long after an application connection
 * was removed. Only a saved, unambiguous profile with a matching live identity
 * may receive new desktop work. No probes or account changes on menu open. */
export function dispatchableProfiles<T extends AgentProfileRecord>(profiles:readonly T[],connections:readonly LiveConnection[],now=Date.now()){
  const seen=new Set<string>();
  return profiles.filter(profile=>{
    const id=profile.agentId || profile.tool;
    const live=profile.connectionId && connections.find(c=>c.connectionId===profile.connectionId &&
      c.tool===profile.tool && (c.agentId||c.tool)===id);
    // Missing legacy capability metadata is safe only when the very same
    // live transport advertises dispatch. An open-only profile stays excluded.
    if(!live || seen.has(live.connectionId) || profile.capabilities?.dispatch===false || live.capabilities?.dispatch!==true)return false;
    if(live.health && live.health.connectionId===live.connectionId && Date.parse(live.health.expiresAt)>now &&
      (live.health.status==='unavailable'||!live.health.canStart))return false;
    seen.add(live.connectionId);
    return true;
  });
}
