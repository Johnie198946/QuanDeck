import type { KnowledgeNote } from '../../src/data/knowledgeNotes';
import { todoLineText } from '../../src/data/noteTodos';
import { headings, type Brief } from './analysisBrief';

export type AnalysisEngine = 'desktop' | 'browser' | 'local';
export const engineDescription: Record<AnalysisEngine,string> = {desktop:'桌面 Agent', browser:'设备端 AI', local:'本地整理'};
export interface AnalysisResultSummary { sectionCount: number; taskCount: number; output: string; outputCount: number }
export interface AnalysisRecord extends AnalysisResultSummary {
  schema: 1; engine: AnalysisEngine; provider?:string; at: string; revision: number; inputs: string[]; request?: string;
}
export interface GenerationEvidence { provider?:string;markdown: string; inputs: string[]; engine: AnalysisEngine; request?: string }
export interface AnalysisCardData { summary: AnalysisResultSummary; record?: AnalysisRecord }
type ProjectNote = KnowledgeNote & { projectAnalysisRecord?: AnalysisRecord };

export function briefRequest(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  const words = Array.from(value.trim().split(/\s+/).join(' '));
  if (!words.length) return;
  return words.length > 100 ? words.slice(0, 99).join('') + '…' : words.join('');
}

export function providedInputs(brief: Brief) {
  return ([[brief.background,'项目背景'],[brief.goal,'目标'],[brief.criteria,'验收标准']] as const).filter(([value])=>!!value.trim()).map(([,label])=>label);
}
export function summarizeAnalysis(markdown:string): AnalysisResultSummary | undefined {
  const sections=new Map<string,string[]>();
  let section:string[]|undefined;
  for(const line of markdown.split(/\r?\n/)) {
    // Inputs may contain their own Markdown headings. Only the five generated
    // headings, in order, mark section boundaries in this compact summary.
    const expected=headings[sections.size];
    if(expected && line.trim()==='## '+expected){section=[];sections.set(expected,section);continue;}
    const text=todoLineText(line);
    if(section && text)section.push(text);
  }
  if(sections.size!==headings.length || ![...sections.values()].every(rows=>rows.length))return;
  const outputs=sections.get('输出物')??[],tasks=sections.get('接下来的任务')??[];
  const characters=Array.from(outputs[0]??'');
  return {sectionCount:sections.size,taskCount:tasks.length,outputCount:outputs.length,
    output:characters.length>100?characters.slice(0,99).join('')+'…':characters.join('')};
}

export function attachAnalysisRecord(note: KnowledgeNote, evidence: GenerationEvidence, at: string): KnowledgeNote {
  const summary = summarizeAnalysis(evidence.markdown);
  if (!summary) throw Error('生成结果缺少所需章节，正文还未写入。');
  const result: ProjectNote = {...note,projectAnalysisRecord:{...summary,schema:1,at,revision:note.revision,engine:evidence.engine,provider:evidence.provider,inputs:[...evidence.inputs],request:briefRequest(evidence.request)}};
  return result;
}

export function readAnalysisCard(note:KnowledgeNote): AnalysisCardData | undefined {
  const record=(note as ProjectNote).projectAnalysisRecord;
  if(record?.schema===1 && Object.prototype.hasOwnProperty.call(engineDescription,record.engine) && Number.isInteger(record.revision) &&
     Number.isFinite(Date.parse(record.at)) && Array.isArray(record.inputs) && record.inputs.every(v=>typeof v==='string') &&
     typeof record.output==='string' && [record.taskCount,record.outputCount,record.sectionCount].every(n=>Number.isInteger(n)&&n>=0))
    return {summary:record,record};
  // Historical manuscripts can have the recognizable five sections without
  // any receipt proving which engine, inputs or time produced the text.
  const legacy=summarizeAnalysis(note.body);
  return legacy ? {summary:legacy} : undefined;
}
