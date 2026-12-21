import type { NoteEvidenceReceipt, PublicKnowledgeSource, UnreadKnowledgeSource } from '../data/knowledgeNotes';

interface NoteQuestionRequest {
  notePurpose?: 'story-map' | 'story-map-source' | 'idea' | 'place-check';
  noteContext?: {title:string;before:string;after:string};
  htmlAnnotationContext?:string;
  ideaInputContext?:string;
  requestId: string;
  noteId: string;
  question: string;
  selection: { quote: string; offset: number };
  revision?: number;
  parentAnswerId?: string;
  discussionProjectId?: string;
  noteProjectChoice?: string;
  agentConnectionId?: string;
  cancellable?: boolean;
}

interface NoteQuestionAnswer {
  travelCards?:import('../data/agentTravelCards').AgentTravelCard[];
  answer: string;
  sourceIds: string[];
  evidenceReceipt?: NoteEvidenceReceipt;
  discussionProjectId?: string;
  discussionProjectName?: string;
  agentConnectionId?: string;
  conversationMode?: 'new' | 'resumed' | 'replayed';
  sources?: PublicKnowledgeSource[];
  unreadSources?: UnreadKnowledgeSource[];
  note?: string;
}

interface ProjectQuestionRequest {
  requestId: string;
  projectId: string;
  edit: boolean;
}

interface ProjectQuestionAnswer {
  requestId: string;
  projectId: string;
  sourceSessionId: string;
  sourceConnectionId: string;
  restoredSession?: boolean;
  answer: string;
}

type QuestionStage = 'accepted' | 'responding' | 'reconnecting';
type QuestionProgress<Stage extends string> = {requestId:string; stage:Stage; text?:string};
type NoteProgress = QuestionProgress<QuestionStage> & {noteId:string;card?:import('../data/agentCard').CardStage;studio?:import('../data/travelStudio').StudioProgress};
type ProjectProgress = QuestionProgress<QuestionStage | 'reading' | 'loaded' | 'restoring'> & {
  projectId:string; ledgerCount?:number; blackboardCount?:number;
};

export type WorkspaceRequest={
  originProjectId?:string;
  channels?:import('../data/chat/channels').AnswerProfile[];
  adaptPresentation?:boolean;
  requestId:string; question:string; context?:string; agentConnectionId?:string; date:string; summary:string; records:string[]; history:string[]; tools:string[];
  notes:{id:string;revision:number;updatedAt:string}[]; projects:{id:string;version:number}[]; allowLookup:boolean; recheckSources?:boolean;
};

export interface AssistantQuestionBridge {
  readWorkspaceFile?(input:{noteId?:string;projectId?:string;fileId:string;term:string;matchOnly?:boolean}):Promise<{status:string;method?:string;text:string;partial:boolean}>;
  askWorkspaceChat?(input:WorkspaceRequest):Promise<{requestId:string;provider:string;answer:string;recheck?:WorkspaceRequest['projects']}|undefined>;
  composeSentence?(input:import('../data/agentCard').CardQuery,check?:(links:[string,string][])=>Promise<(boolean|null)[]>):Promise<import('../data/agentCard').CardReply>;
  prepareTravelIdeas?():Promise<void>;
  composeStudio?(input:import('../data/travelStudio').StudioRequest,
    check?:(links:[string,string][])=>Promise<(boolean|null)[]>):Promise<(import('../data/travelStudio').StudioResult & {savedDirect?:true})|import('../data/travelStudio').StudioDecision>;
  loadIdeaAlbum?(input:import('../data/travelStudio').IdeaAlbumRequest,
    check?:(links:[string,string][])=>Promise<(boolean|null)[]>):Promise<import('../data/travelStudio').IdeaAlbumRequest & {photos:import('../data/travelStudio').TravelPhotoRef[];previewOnly?:boolean}>;
  travelPicture?(url:string,full?:boolean):Promise<string>;
  expandKnowledge?(input: NoteQuestionRequest): Promise<NoteQuestionAnswer>;
  answerProjectChat?(input: ProjectQuestionRequest): Promise<ProjectQuestionAnswer>;
  onNoteAnswerProgress?(callback: (event: NoteProgress) => void): () => void;
  onProjectChatProgress?(callback: (event: ProjectProgress) => void): () => void;
  stopAssistant?(requestId:string): Promise<{requestId:string; stopped:boolean}>;
}

// Share one native listener per renderer. A separate IPC listener for every
// active turn would fan out every streamed paragraph to all other questions.
type ProgressSink=(event:NoteProgress)=>void;
const progressByBridge=new WeakMap<AssistantQuestionBridge,{
  routes:Map<string,ProgressSink>; unsubscribe:()=>void;
}>();
export function watchNoteProgress(host:AssistantQuestionBridge,id:string,receive:ProgressSink) {
  if(!host.onNoteAnswerProgress)return;
  let channel=progressByBridge.get(host);
  if(!channel) {
    const routes=new Map<string,ProgressSink>();
    const unsubscribe=host.onNoteAnswerProgress(event=>routes.get(event.requestId)?.(event));
    channel={routes,unsubscribe};
    progressByBridge.set(host,channel);
  }
  channel.routes.set(id,receive);
  return ()=>{
    if(!channel.routes.delete(id) || channel.routes.size)return;
    progressByBridge.delete(host);
    channel.unsubscribe();
  };
}
