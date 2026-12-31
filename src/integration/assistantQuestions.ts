import type { NoteEvidenceReceipt, PublicKnowledgeSource, UnreadKnowledgeSource } from '../data/knowledgeNotes';
import { desktopHost } from './desktop';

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
  agentConnectionId?:string;
  requestId: string;
  projectId: string;
  edit: boolean;
}

interface ProjectQuestionAnswer {
  requestId: string;
  projectId: string;
  sourceSessionId: string;
  sourceConnectionId: string;
  provider?: string;
  restoredSession?: boolean;
  answer: string;
}

type QuestionStage = 'accepted' | 'responding' | 'reconnecting';
type QuestionProgress<Stage extends string> = {requestId:string; stage:Stage; text?:string};
type NoteProgress = QuestionProgress<QuestionStage> & {noteId:string;card?:import('../data/agentCard').CardStage;studio?:import('../data/travelStudio').StudioProgress};
type ProjectProgress = QuestionProgress<QuestionStage | 'places' | 'reading' | 'loaded' | 'restoring'> & {
  projectId:string; provider?:string; ledgerCount?:number; blackboardCount?:number;
};

export type WorkspaceRequest={
  methodPlan?:import('../data/requestMethods').MethodPlan;
  originProjectId?:string;
  channels?:import('../data/chat/channels').AnswerProfile[];
  adaptPresentation?:boolean;
  requestId:string; question:string; context?:string; agentConnectionId?:string; date:string; summary:string; records:string[]; history:string[]; tools:string[];
  notes:{id:string;revision:number;updatedAt:string}[]; projects:{id:string;version:number}[]; allowLookup:boolean; recheckSources?:boolean;
};

type Preparation='studio'|'project'|'selection'|'intent'|'dialogue';
export interface AssistantQuestionBridge {
  readWorkspaceFile?(input:{noteId?:string;projectId?:string;fileId:string;term:string;matchOnly?:boolean}):Promise<{status:string;method?:string;text:string;partial:boolean}>;
  askWorkspaceChat?(input:WorkspaceRequest):Promise<{requestId:string;provider:string;answer:string;recheck?:WorkspaceRequest['projects']}|undefined>;
  composeSentence?(input:import('../data/agentCard').CardQuery,check?:(links:[string,string][])=>Promise<(boolean|null)[]>):Promise<import('../data/agentCard').CardReply>;
  prepareTravelIdeas?():Promise<void>;
  prepareConversation?(projectId?:string,kind?:Preparation,connectionId?:string):Promise<void>;
  composeStudio?(input:import('../data/travelStudio').StudioRequest,
    check?:(links:[string,string][])=>Promise<(boolean|null)[]>):Promise<(import('../data/travelStudio').StudioResult & {savedDirect?:true})|import('../data/travelStudio').StudioDecision>;
  loadIdeaAlbum?(input:import('../data/travelStudio').IdeaAlbumRequest,
    check?:(links:[string,string][])=>Promise<(boolean|null)[]>):Promise<import('../data/travelStudio').IdeaAlbumRequest & {photos:import('../data/travelStudio').TravelPhotoRef[];previewOnly?:boolean}>;
  travelPlaces?:import('../data/tripAtlas').AtlasReader;
  travelPicture?(url:string,full?:boolean|'local'):Promise<string>;
  travelUploadText?(bytes:Uint8Array):Promise<{text:string;partial:boolean}>;
  expandKnowledge?(input: NoteQuestionRequest): Promise<NoteQuestionAnswer>;
  answerProjectChat?(input: ProjectQuestionRequest): Promise<ProjectQuestionAnswer>;
  onNoteAnswerProgress?(callback: (event: NoteProgress) => void): () => void;
  onProjectChatProgress?(callback: (event: ProjectProgress) => void): () => void;
  stopAssistant?(requestId:string): Promise<{requestId:string; stopped:boolean}>;
  endTemporary?(id:string):Promise<boolean>;
}

// An input hint carries no keystrokes, note content, path or permissions.
let hint:{key:string;until:number}|undefined;
export function prepareConversation(projectId?:string,kind:Preparation='studio',connectionId?:string){
  const host=desktopHost();
  if(!host?.prepareConversation)return;
  const key=JSON.stringify([projectId,kind,connectionId]);
  const now=performance.now();
  if(hint?.key===key&&hint.until>now)return;
  hint={key,until:now+10_000};
  void host.prepareConversation(projectId,kind,connectionId).catch(()=>{});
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
