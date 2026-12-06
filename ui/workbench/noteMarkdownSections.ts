import {inlineRouteMapLanguage, readInlineRouteMap} from '../../src/data/inlineRouteMap';
import {readTravelRoute} from '../../src/data/travelRoute';

/** Keep structured route cards separate from ordinary prose and fenced examples. */
export function* noteMarkdownSections(body:string) {
  let fence:{marker:string;kind:'route'|'inline-map'|'code'}|undefined;
  let lines:string[]=[];
  for(const line of body.split(/\r?\n/u)) {
    if(fence) {
      const close=/^ {0,3}(`{3,}|~{3,})\s*$/.exec(line);
      if(close && close[1][0]===fence.marker[0] && close[1].length>=fence.marker.length) {
        yield {kind:fence.kind,text:lines.join('\n')} as const;
        lines=[];fence=undefined;
      } else lines.push(line);
      continue;
    }
    const start=/^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if(start) {
      if(lines.length)yield {kind:'text',text:lines.join('\n')} as const;
      lines=[];
      const language=start[2].trim().split(/\s+/,1)[0];
      fence={marker:start[1],kind:language==='quandeck-route'?'route':language===inlineRouteMapLanguage?'inline-map':'code'};
    } else lines.push(line);
  }
  if(lines.length)yield {kind:fence ? fence.kind : 'text',text:lines.join('\n')} as const;
}

export function noteInlineMapFigure(json:string) {
  if(json.length>20000)return [];
  try { return readInlineRouteMap(JSON.parse(json)); }
  catch { return []; }
}

export function noteRouteFigure(json:string) {
  if(json.length>96000)return;
  try { return readTravelRoute(JSON.parse(json)); }
  catch { return; }
}
