import { configuredAgentIdentity, getConfiguredAgents } from '../../integration/configuredAgents';
import { TOOL_LABELS, type ToolId } from '../../integration/contracts';
import { AgentLogo, type AgentLogoIdentity } from './AgentLogo';
import { Icon } from './Icon';

export function providerTool(value?: string) {
  const key = value?.trim().toLowerCase();
  if (!key) return;
  if (key === 'deepseek') return 'dsh';
  return (Object.keys(TOOL_LABELS) as ToolId[]).find(tool =>
    key === tool || key === TOOL_LABELS[tool].toLowerCase());
}

interface ReplyIdentity {
  provider?: string;
  connection?: string;
  agent?: AgentLogoIdentity;
  pending?: boolean;
  size?: number;
}

// Only a new request can inherit the default. A completed reply keeps its
// original provider even after reconnection, handoff or profile removal.
export function replyIdentity({provider, connection, agent, pending}: ReplyIdentity) {
  const profiles = getConfiguredAgents();
  const selected = connection ? profiles.find(p => p.connectionId === connection)
    : agent ? profiles.find(p => (p.agentId || p.tool) === agent.id)
    : pending && !provider && profiles[0]?.connectionId ? profiles[0] : undefined;
  const tool = providerTool(provider) || selected?.tool || agent?.runtimeConnection?.tool || providerTool(agent?.id);
  const own = agent?.runtimeConnection?.tool || selected?.tool || providerTool(agent?.id);
  if (agent && (!tool || !own || tool === own)) return {agent, tool};
  if (tool) return {agent:configuredAgentIdentity(tool, selected?.tool === tool ? selected : undefined), tool};
}

export function ReplyAgent(props: ReplyIdentity) {
  const identity = replyIdentity(props);
  const size = props.size ?? 24;
  const label = identity?.agent.name || props.provider || '项目助手';
  return <span className="qd-reply-agent" title={label} data-provider={identity?.tool}
    style={{display:'inline-flex',alignItems:'center',justifyContent:'center',width:size,height:size,flexShrink:0}}>
    {identity ? <AgentLogo agent={identity.agent} tool={identity.tool} size={size} label={label}/> :
      <span role="img" aria-label={label} style={{display:'flex'}}><Icon name="message" size={Math.round(size*.74)}/></span>}
  </span>;
}
