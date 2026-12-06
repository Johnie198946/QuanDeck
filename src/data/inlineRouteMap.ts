import { locateSelection, type NoteSelection } from './knowledgeNotes';
import { taskResultRoutes, type ResultRoute } from './taskResultRoutes';

export const inlineRouteMapLanguage = 'quandeck-route-map';

export function inlineRouteMapBlock(routes: readonly ResultRoute[]) {
  const sources = taskResultRoutes('', routes.map(({source})=>({url:source}))).map(({source})=>source);
  if (!sources.length) throw Error('这份成果没有可插入的路线。');
  return '```'+inlineRouteMapLanguage+'\n'+JSON.stringify({version:1,sources})+'\n```';
}

export function readInlineRouteMap(value: unknown): ResultRoute[] {
  if (!value || typeof value !== 'object') return [];
  const block = value as {version?:unknown;sources?:unknown};
  if (block.version !== 1 || !Array.isArray(block.sources) || !block.sources.length || block.sources.length > 4 ||
      !block.sources.every(url=>typeof url === 'string')) return [];
  return taskResultRoutes('', block.sources.map(url=>({url})));
}

export function insertInlineRouteMap(body:string, selection:NoteSelection, block:string) {
  const start=locateSelection(body,selection);
  if(start===undefined) throw Error('原选段的位置已变化，请在原笔记重新选词派发。');
  const end=start+selection.quote.length;
  const rest=body.slice(end);
  // Keep the surrounding Markdown paragraph or list together.
  const separator=/\r?\n[ \t]*\r?\n/.exec(rest);
  const offset=separator ? end+separator.index : body.length;
  const before=body.slice(0,offset);
  const after=body.slice(offset);
  if(after.trimStart().startsWith(block) || before.trimEnd().endsWith(block)) return body;
  return before+'\n\n'+block+after;
}
