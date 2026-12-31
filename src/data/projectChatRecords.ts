import type { IntakeRecord } from './noteTaskIntake';
import type { KnowledgeNote } from './knowledgeNotes';
import type { OutputAttachment } from './types';

export interface ChatScope { taskId: string; itemId?: string }

export type ChatMaterial =
  | {kind:'file'|'receipt';file:OutputAttachment;excerpt?:string}
  | {kind:'link';url:string};

export type ChatQuoteSource = 'analysis' | 'assistant' | 'user';

export interface ProjectChatQuote {
  text: string;
  source: ChatQuoteSource;
  sourceId: string;
  revision?: number;
  /** Offset in the displayed source message, including preceding paragraphs. */
  offset: number;
  before: string;
  after: string;
}

export interface ChatReply {
  workspace?:boolean;
  source: 'local' | 'desktop' | 'browser';
  sourceConnectionId?: string;
  provider?: string;
  restoredSession?: boolean;
  text: string;
  elapsed?: number;
  timing?: import('./studioProgress').StudioTiming;
  brief?: import('./projectBriefConversation').BriefConversation;
  taskIds?: string[];
  revision?: { markdown: string; baseHash: string };
  applied?: boolean;
}

/** A bounded, read-only excerpt from the project as it stood when the question was sent. */
export type ProjectReference = {
  kind:'goal'|'criteria'|'delivery'|'input'|'progress'|'resource'|'attachment'|'schedule'|'quote'|'project';
  key:string;
  title:string;
  excerpt:string;
  offset:number;
  clipped?:boolean;
};

export interface ProjectChatTurn {
  /** The user's submitted text can be recovered even if no reply arrives. */
  memoryInput?:true;
  agentConnectionId?:string;
  agentAutomatic?:true;
  references?:ProjectReference[];
  resourceKey?:string;
  compareKey?:string;
  passage?:ProjectReference;
  projectView?:string;
  methodPlan?:import('./requestMethods').MethodPlan;
  workspace?:import('./chat/catalog').WorkspaceScope;
  channel?: import('./chat/channels').ChatChannel;
  id: string;
  attempt: string;
  question: string;
  scope?: ChatScope;
  quote?: ProjectChatQuote;
  materials?: ChatMaterial[];
  at: string;
  answeredAt?: string;
  status: 'guide' | 'working' | 'answered' | 'failed' | 'stopped';
  error?: string;
  activity?: string[];
  partial?: string;
  provider?: string;
  briefMode?: boolean;
  tripMode?: boolean;
  itineraryView?:{owner:string;revision:number;localOnly?:true};
  itineraryRequest?:{owner:string;revision:number;version:string;days?:number;start?:string;localOnly?:true};
  itineraryResult?:{state:'filled'|'changed'|'incomplete'|'undone';revision?:number;signature?:string;
    prior?:{dayIds:string[];mapLocalOnly?:true;schedule?:import('./tripPlan').TripSchedule};wasPlanning?:boolean};
  execution?: boolean;
  briefAction?: string;
  feedback?: 'up' | 'down' | null;
  reply?: ChatReply;
}

export type ChatNote = KnowledgeNote & {
  projectTaskIntakes?: Record<string, IntakeRecord>;
  projectCollectedReplies?:string[];
  /** First save of a currently collected reply or task result. Legacy saves are undated. */
  projectCollectionTimes?:Record<string,string>;
  projectCollectionNames?:Record<string, string>;
  projectAnalysisChat?: ProjectChatTurn[];
  projectChatDraftMaterials?: ChatMaterial[];
};
