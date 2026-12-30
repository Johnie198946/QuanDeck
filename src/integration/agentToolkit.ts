import type { ToolId } from './contracts';

export interface ToolTarget {
  agentId: string;
  tool: ToolId;
  displayName?: string;
  connectionId: string;
}
export interface ToolkitItem {
  id: string;
  name: string;
  icon: 'link' | 'play' | 'search' | 'document' | 'sliders';
  url: string;
  present: boolean;
  remote?: boolean;
  existingOnly?: boolean;
  sessionDefault?: boolean;
  summary: string;
  check: string;
  note?: string;
}
export type ToolRequest = Pick<ToolTarget,'agentId'|'connectionId'> & {
  action: 'install' | 'test';
  toolId: string;
  requestId: string;
  configureBrowser?: boolean;
  offerId?: string;
};
export interface ToolResult extends ToolRequest {
  stage: 'sending'|'running'|'permission'|'checking'|'stopping'|'failed'|'interrupted'|'ready'|'connected'|'user'|'stale'|'unavailable';
  runId?: string;
  detail?: string;
  version?: string;
  startedAt: number;
  finishedAt?: number;
}
export interface ToolSnapshot {
  agents: ToolTarget[];
  tools: ToolkitItem[];
  suggestions: boolean;
  results: ToolResult[];
  active: string[];
}
export type ToolOffer = Omit<ToolTarget,'tool'> & {provider:ToolId;offerId:string;tool:ToolkitItem};
export type ToolEvent = {type:'change'|'suggestion'} | {type:'progress';stage:ToolResult['stage']} | {type:'result';record:ToolResult;name:string} | {type:'notice';message:string};
export interface AgentToolkitBridge {
  readAgentToolkit?(): Promise<ToolSnapshot>;
  startAgentTool?(input: ToolRequest): Promise<void>;
  stopAgentTool?(id: string): Promise<void>;
  getAgentToolOffer?(): Promise<ToolOffer|null>;
  dismissAgentTool?(id: string): Promise<void>;
  setAgentToolSuggestions?(value: boolean): Promise<void>;
  onAgentToolkit?(listener: (event: ToolEvent) => void): () => void;
}
