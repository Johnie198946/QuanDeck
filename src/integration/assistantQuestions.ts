import type { NoteEvidenceReceipt, PublicKnowledgeSource, UnreadKnowledgeSource } from '../data/knowledgeNotes';

interface NoteQuestionRequest {
  notePurpose?: 'story-map' | 'story-map-source' | 'external-collect' | 'idea' | 'place-check';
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
type NoteProgress = QuestionProgress<QuestionStage> & {noteId:string};
type ProjectProgress = QuestionProgress<QuestionStage | 'reading' | 'loaded' | 'restoring'> & {
  projectId:string; ledgerCount?:number; blackboardCount?:number;
};

export interface AssistantQuestionBridge {
  expandKnowledge?(input: NoteQuestionRequest): Promise<NoteQuestionAnswer>;
  answerProjectChat?(input: ProjectQuestionRequest): Promise<ProjectQuestionAnswer>;
  onNoteAnswerProgress?(callback: (event: NoteProgress) => void): () => void;
  onProjectChatProgress?(callback: (event: ProjectProgress) => void): () => void;
  stopAssistant?(requestId:string): Promise<{requestId:string; stopped:boolean}>;
}
