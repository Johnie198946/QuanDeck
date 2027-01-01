import { localValues } from './protectedStorage';
import { useEffect, useMemo, useState } from "react";
import type { WorkdeckDataSource, AgentRegistration } from "../data/repository";
import type { Agent } from "../data/types";
import type { ConnectionInput, ConnectionTest, ToolId } from "./contracts";
import type { RuntimeCommands, RuntimeConnectionBinding } from "../data/runtimeContracts";
import { commitPreference } from "./preferenceStorage";
import { TOOL_LABELS } from "./contracts";
import { applicationAgentProfiles, canAttemptAgentDispatch } from './agentProfiles';
import { getTestedConnections, removeTestedConnection } from "./gateway";

export interface ConfiguredAgent extends ConnectionInput {
  id: string;
  scope?: 'application';
  tool: ToolId;
  projectPath: string;
  configuredAt: string;
  connectionId?: string;
  capabilities?: ConnectionTest['capabilities'];
  previousApplicationConnection?: ConnectionInput & { connectionId: string };
  previousConnection?: { input: ConnectionInput; binding: RuntimeConnectionBinding; projectId: string };
}
export { replaceConfiguredAgentConnection, restoreConfiguredAgentConnection } from './agentConnectionReplacement';
export const CONFIGURED_AGENTS_KEY = "quandeck.configured-agents.v1";
/** Only an authoritative empty setting means first use. Unknown, unreadable
 * or older records must never turn a connection problem into a setup prompt. */
export function isEmptyAgentSetting(value: string | null | undefined) {
  if (value === null) return true;
  if (!value) return false;
  try {
    const records: unknown = JSON.parse(value);
    return Array.isArray(records) && records.length === 0;
  } catch { return false; }
}
const KEY = CONFIGURED_AGENTS_KEY;
const EVENT = "quandeck:agent-configured";
const COLORS: Record<ToolId, string> = { codex: "#527f9e", claude: "#bd7856", cursor: "#6e6d8a", opencode: "#527b6b", dsh: "#526dc5", antigravity: "#3978d3", hermes: "#776356", workbuddy: "#527f9e" };
export function getConfiguredAgents(): ConfiguredAgent[] {
  try {
    const value: unknown = JSON.parse(localValues.getItem(KEY) || "[]");
    return Array.isArray(value) ? value.filter((entry) => entry && typeof entry.id === "string" && Object.prototype.hasOwnProperty.call(TOOL_LABELS, entry.tool) && typeof entry.projectPath === "string") : [];
  } catch { return []; }
}
export function configuredAgentIdentity(tool: ToolId, profile?: Pick<ConnectionInput, 'agentId' | 'displayName'>): AgentRegistration {
  const name = profile?.displayName?.trim() || TOOL_LABELS[tool];
  return { id: profile?.agentId || tool, name, short: name, color: COLORS[tool] };
}
/** The business service owns identity; local connection preferences are saved only after registration succeeds. */
export function connectionCanSave(result: ConnectionTest | undefined | null): result is ConnectionTest & { connectionId: string } {
  return !!result?.connectionId && (result.status === "ready" || result.discussionOpen === true);
}
export async function persistAgentConfiguration(api: Pick<WorkdeckDataSource, "registerAgent"> & Partial<Pick<RuntimeCommands, "bindRuntimeConnection">>, input: ConnectionInput, receipt?: ConnectionTest, options?: {applicationDefault?: boolean; requireEmpty?: boolean}) {
  const agentId = input.agentId || input.tool;
  const tested = receipt ?? getTestedConnections().find(entry => entry.tool === input.tool && (entry.agentId || entry.tool) === agentId && entry.projectPath === input.projectPath.trim());
  if (!connectionCanSave(tested) || tested.tool !== input.tool || tested.projectPath !== input.projectPath.trim()) throw new Error("请先测试当前工具与项目连接，验证成功后再保存");
  if ((tested.agentId || tested.tool) !== agentId) throw new Error("连接身份已变化，请重新测试后保存");
  for (const key of ["binary", "nodePath", "provider", "model"] as const) {
    if (input[key]?.trim() && tested[key] !== input[key]!.trim()) throw new Error("连接参数已变化，请重新测试后保存");
  }
  if (!!input.codexSystemProxy !== !!tested.codexSystemProxy) throw new Error("网络设置已变化，请重新测试后保存");
  if (JSON.stringify(input.dshModelSource ?? null) !== JSON.stringify(tested.dshModelSource ?? null)) throw new Error("模型来源已变化，请重新测试后保存");
  if (tested.status === "ready" && tested.capabilities.dispatch && !options?.applicationDefault && !api.bindRuntimeConnection) throw new Error("请使用桌面版连接本地执行服务");
  // The welcome flow never edits an existing configuration. Another window
  // may save one while the connection is being tested or registered.
  const checkFirstConnection = () => {
    if (options?.requireEmpty && !isEmptyAgentSetting(localValues.getItem(KEY))) {
      throw Error("已在其他窗口配置 Agent，请回到「Agent 管理」查看。");
    }
  };
  checkFirstConnection();
  const dispatchable = tested.status === "ready" && tested.capabilities.dispatch;
  const first = dispatchable && !getConfiguredAgents().some(entry => canAttemptAgentDispatch(entry));
  const result = await api.registerAgent({ ...configuredAgentIdentity(input.tool, input), ...(!dispatchable ? { makeDefault: false } : first ? { makeDefault: true } : {}) });
  if (!result.ok) throw new Error(result.message ?? "Agent 身份登记失败，配置尚未保存");
  if (tested.status === "ready" && tested.capabilities.dispatch && !options?.applicationDefault) {
    const bound = await api.bindRuntimeConnection!(agentId, {connectionId:tested.connectionId,tool:tested.tool,projectPath:tested.projectPath,capabilities:tested.capabilities,provider:tested.provider,model:tested.model});
    if (!bound.ok) throw new Error(bound.message ?? "本地执行连接尚未绑定，请重试");
  }
  checkFirstConnection();
  return saveConfiguredAgent({ ...input, binary:tested.binary ?? input.binary, connectionId:tested.connectionId, capabilities:tested.capabilities, ...(options?.applicationDefault ? {scope:'application' as const} : {}) });
}
export async function saveConfiguredAgent(input: ConnectionInput & { connectionId?: string; scope?: 'application'; capabilities?: ConnectionTest['capabilities'] }) {
  const expected = localValues.getItem(KEY) ?? "[]";
  const records = getConfiguredAgents();
  const existing = records.find((entry) => (entry.agentId || entry.tool) === (input.agentId || input.tool) && (input.scope === 'application' ? entry.scope === 'application' : entry.scope !== 'application' && entry.projectPath === input.projectPath.trim()));
  const record = { ...input, projectPath: input.projectPath.trim(), id: existing?.id ?? crypto.randomUUID(), configuredAt: new Date().toISOString() };
  const retained = records.filter((entry) => entry.id !== record.id);
  if (record.scope === 'application') {
    const index=existing ? records.findIndex(entry => entry.id === existing.id) : retained.findIndex(entry => (entry.agentId || entry.tool) === (record.agentId || record.tool));
    retained.splice(index < 0 ? retained.length : index,0,record);
  } else retained.push(record);
  const value = JSON.stringify(retained);
  await commitPreference(KEY, expected, value, "[]");
  window.dispatchEvent(new Event(EVENT));
  return record;
}
export async function removeConfiguredAgent(id: string, reviewed?: ConfiguredAgent) {
  const expected = localValues.getItem(KEY) ?? "[]";
  const records = getConfiguredAgents();
  const previous = records.find(entry => entry.id === id);
  if (!previous || (reviewed && JSON.stringify(previous) !== JSON.stringify(reviewed))) throw Error("配置已更新，请重新核对。");
  const belongs = (entry: ConfiguredAgent) => (entry.agentId || entry.tool) === (previous.agentId || previous.tool);
  const retained = records.filter(entry => !belongs(entry));
  await commitPreference(KEY, expected, JSON.stringify(retained), "[]");
  for (const entry of records.filter(belongs)) {
    if (!retained.some(other => entry.connectionId ? entry.connectionId === other.connectionId : entry.tool === other.tool && entry.projectPath === other.projectPath))
      removeTestedConnection(entry.tool, entry.projectPath, entry.connectionId);
  }
  window.dispatchEvent(new Event(EVENT));
}
export function testForConfig(config: ConfiguredAgent, tested: ConnectionTest[]) {
  return tested.find((entry) => config.connectionId ? entry.connectionId === config.connectionId : entry.tool === config.tool && (entry.agentId || entry.tool) === (config.agentId || config.tool) && entry.projectPath === config.projectPath);
}
export function toolForAgent(agent: Agent): ToolId | undefined {
  const profile = getConfiguredAgents().find(entry => (entry.agentId || entry.tool) === agent.id);
  if (profile) return profile.tool;
  if (agent.id === "claude" || agent.name === "Claude Code") return "claude";
  if (agent.id === "codex" || agent.name === "Codex") return "codex";
  if (agent.id === "cursor" || agent.name === "Cursor") return "cursor";
  if (agent.id === "opencode" || agent.name === "OpenCode") return "opencode";
  if (agent.id === "antigravity" || agent.name === "Antigravity") return "antigravity";
  if (agent.id === "hermes" || agent.name === "Hermes") return "hermes";
  if (agent.id === "workbuddy" || agent.name === "WorkBuddy") return "workbuddy";
  if (agent.id === "dsh" || agent.name === "DeepSeek Harness") return "dsh";
}
export function applicationAgentEntries(records:ConfiguredAgent[]) {
  const entries = new Map<string, ConfiguredAgent>();
  for (const record of records) {
    const id = record.agentId || record.tool;
    const current = entries.get(id);
    if (!current || (record.scope === 'application' && current.scope !== 'application')) entries.set(id, record);
  }
  return [...entries.values()];
}
export function configuredAgentOptions(snapshotAgents: Agent[], configured: ConfiguredAgent[]) {
  if (!snapshotAgents.length) return [];
  const ids = new Set(configured.map(entry => entry.agentId || entry.tool));
  const byId = new Map<string, Agent>();
  const custom: Agent[] = [];
  for (const agent of snapshotAgents) {
    if (!byId.has(agent.id)) byId.set(agent.id, agent);
    if (agent.custom && !ids.has(agent.id)) custom.push(agent);
  }
  return [...ids].flatMap(id => byId.get(id) ?? []).concat(custom);
}
export function useConfiguredAgents(snapshotAgents: Agent[]) {
  const [configured, setConfigured] = useState(getConfiguredAgents);
  const [tested, setTested] = useState(getTestedConnections);
  useEffect(() => {
    const update = () => { setConfigured(getConfiguredAgents()); setTested(getTestedConnections()); };
    for (const name of [EVENT, "quandeck:gateway-tested", "quandeck:gateway-settings", "storage"]) window.addEventListener(name, update);
    return () => { for (const name of [EVENT, "quandeck:gateway-tested", "quandeck:gateway-settings", "storage"]) window.removeEventListener(name, update); };
  }, []);
  const selection = useMemo(() => {
    const entries = applicationAgentEntries(configured);
    const {profiles, labelFor} = applicationAgentProfiles(configured);
    const profileLabels = Object.fromEntries(entries.map(entry => {
      const id = entry.agentId || entry.tool;
      return [id, labelFor(id)];
    }));
    return {configured:entries, reusableProfiles:profiles, profileLabels};
  }, [configured]);
  const agents = useMemo(() => configuredAgentOptions(snapshotAgents, selection.configured), [snapshotAgents, selection]);
  return { ...selection, tested, agents };
}
