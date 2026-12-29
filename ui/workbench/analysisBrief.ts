import { sessionValues } from '../../src/integration/protectedStorage';
import type { ProjectAssistantRequest } from './projectAssistantRequest';
import { desktopHost } from '../../src/integration/desktop';
import type { ProjectAnalysis } from '../../src/data/projectAnalysis';

export type Brief = { background: string; goal: string; criteria: string };
export const emptyBrief: Brief = { background: '', goal: '', criteria: '' };
export const headings = ['项目背景', '项目要求', '验收标准', '输出物', '接下来的任务'];

function items(value: string) {
  return value.split(/\n+|(?<=[；;。])/u).map(line => line.trim().replace(/^(?:[-*•]\s+|\d+[.)、]\s*)/, '')).filter(Boolean);
}
function bullets(lines: string[]) {
  return [...new Set(lines)].map(line => '- ' + line).join('\n');
}
function draft(brief: Brief, result?: ProjectAnalysis) {
  const goals = items(brief.goal);
  const criteria = items(brief.criteria);
  const tasks = result?.tasks?.map(task => task.title.trim()).filter(Boolean) ?? [];
  const expected = result?.tasks?.map(task => task.expected?.trim()).filter((line): line is string => !!line) ?? [];
  const outputs = goals.map(line => line.replace(/^(?:请|我想|希望|需要|我们要|我们想要)\s*/,'').replace(/^(?:制作|完成|编写|撰写|开发|交付|输出|整理出|生成|设计出|做出|提供)(?:一份|一张|一个|一套)?\s*/,'') || line);
  const sections = [
    [brief.background.trim(), result?.summary?.trim()].filter(Boolean).join('\n\n'),
    bullets(goals), bullets(criteria), bullets(expected.length ? expected : outputs),
    bullets(tasks.length ? tasks : [...goals, ...criteria.map(line => '核对：' + line)]),
  ];
  return sections.map((content, i) => '## ' + headings[i] + '\n' + content).join('\n\n');
}

export function hasProjectAnalyst() { return !!desktopHost()?.analyzeProject; }

export async function generateBrief(projectId: string, name: string, brief: Brief, request: ProjectAssistantRequest, localOnly = false, onProvider?:(tool:string)=>void) {
  const analyze = !localOnly && desktopHost()?.analyzeProject;
  if (!analyze) return draft(brief);
  const result = await request.invoke(requestId => analyze({requestId,projectId, name, goal:brief.goal.trim(),
    information:'项目背景\n'+brief.background.trim()+'\n\n验收标准\n'+brief.criteria.trim()+'\n请为每项任务写明预期交付物。'}));
  if (!result?.sourceId || !result.summary?.trim() || !Array.isArray(result.tasks)) throw Error('项目分析结果不完整，请重试。');
  if(result.provider)onProvider?.(result.provider);
  return draft(brief,result);
}

export function readBrief(key: string): Brief {
  try {
    const saved = JSON.parse(sessionValues.getItem(key) || 'null');
    if (saved && [saved.background,saved.goal,saved.criteria].every(value => typeof value==='string')) return saved;
  } catch { /* The editor also works with in-memory inputs. */ }
  return {...emptyBrief};
}
