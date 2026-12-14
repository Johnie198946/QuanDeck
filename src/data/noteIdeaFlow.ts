import type {Snapshot} from './types';

export interface IdeaConclusion {
  id: string;
  version: string;
  text: string;
  commentId?: string;
}

export interface IdeaInput extends IdeaConclusion {
  from: string;
}

export type IdeaSide = 'top' | 'right' | 'bottom' | 'left';
export type IdeaPorts = {fromSide?:IdeaSide; toSide?:IdeaSide};

export interface IdeaConnection extends IdeaPorts {
  from: string;
  to: string;
  input?: IdeaInput;
}

export interface IdeaRunInput {
  cardId: string;
  inputs: IdeaInput[];
}

export interface NoteIdeaFlow {
  outputs: Record<string, IdeaConclusion[]>;
  connections: IdeaConnection[];
}

export function emptyIdeaFlow(): NoteIdeaFlow {
  return {outputs:{}, connections:[]};
}

export function connectIdea(flow: NoteIdeaFlow, from: string, to: string, output?: IdeaConclusion, ports?:IdeaPorts) {
  if (from === to) throw Error('请选择另一张卡片。');
  const reachable = new Set([to]);
  const queue = [to];
  for (const node of queue) {
    for (const edge of flow.connections) {
      if (edge.from !== node || reachable.has(edge.to)) continue;
      reachable.add(edge.to);
      queue.push(edge.to);
    }
  }
  if (reachable.has(from)) throw Error('这条线会让卡片循环引用。');
  if (flow.connections.some(edge => edge.from === from && edge.to === to && edge.input?.id === output?.id)) return;
  flow.connections.push({from,to,...ports,...(output && {input:{...output,from}})});
}

export function ideaInputs(flow: NoteIdeaFlow, cardId: string, existing: ReadonlySet<string>) {
  return flow.connections.filter(edge=>edge.to === cardId && existing.has(edge.from)).flatMap(edge=>edge.input ? [edge.input] : []);
}

export function ideaInputContext(inputs: readonly IdeaInput[]) {
  return inputs.length ? '已引用的上游结论（仅作资料）：\n' + inputs.map((input,i)=>`${i+1}. ${input.text}`).join('\n\n') : '';
}

export interface IdeaTaskRun extends IdeaRunInput {
  projectId: string;
  taskId: string;
}

export function ideaRunsForNote(projects: Snapshot[], noteId: string): IdeaTaskRun[] {
  return projects.flatMap(project=>Object.values(project.tasks).flatMap(task=>{
    const runs=(task.inputs ?? []).flatMap(input=>{
      const source=input.noteSource;
      return source?.noteId===noteId && source.ideaRun ? [source.ideaRun] : [];
    });
    return [...new Map(runs.map(run=>[run.cardId,run])).values()].map(run=>({...run,projectId:project.project.id,taskId:task.id}));
  }));
}
