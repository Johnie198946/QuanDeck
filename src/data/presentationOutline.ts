import type {PageSeed} from './notePages';

// This convention belongs inside the existing answer field. It must not
// replace a structured provider envelope or the author's explicit format.
export const slideOutlineGuide='逐页写大纲，每页从独立一行「## P01 短标题」开始，按页序连续编号，标题不超过 18 字。更新整份大纲时只给一份合并后的新稿，沿用未变的标题和手改内容，增删后从 P01 重新连号。每页分段写「结论：一句可上屏的判断」、2 至 3 行「- 短要点」、「画面：表达关系和具体标签」、「素材：依据、出处或待核实项」。封面和结束页按内容精简。每页单列，不合写 P1–P3，不把来源页码当成新页，不用表格或代码围栏包大纲。各段之间留一空行，共用素材写回各自页面。没有依据就标待补，不编造数字。';
export const slideTaskGuide='仅当用户本轮要制作整份 PPT、幻灯片或演示文稿，或索要其逐页纲要时，在交付正文中采用以下格式。指定格式、只改某页、单图、分析现有文件时遵从原要求。'+slideOutlineGuide;

export type NumberedPage=PageSeed&{number:number};
type Section={start:number;end:number;label:string;lines:string[];shared:string[]};
const maxPages=200;
const heading=/^#{1,6}\s+/;
const bullet=/^(?:[-*+]\s+|[·•‧・●▪◦]\s*|\d{1,3}[.、)）]\s*)/u;
const prefix=/^第[零一二两三四五六七八九十百\d]+[章节部篇]\s*[:：、.．]?\s*/u;
const source=/^(?:共用|共享|参考|所需|所用|可用|建议|本章)?(?:素材|配图素材|图源|图号|来源|出处|材料|依据|证据|参考资料|原稿|数据来源)(?:建议|与依据|与来源|来源)?\s*[:：]/u;
const field=/^(?:结论|核心观点|核心结论|一句话|判断|要点|关键点|讲稿|内容|文案|画面|画面建议|配图|版式|布局|图示|视觉建议|图表|说明|标题)\s*[:：]/u;
const digits='[0-9零一二两三四五六七八九十百]{1,4}';
const pageToken='(?:(?:p(?:age)?|slide|第(?=\\s*'+digits+'\\s*(?:页|[-‐‑‒–—−~～－至到])))\\s*[.．]?\\s*('+digits+')(?:\\s*页)?|('+digits+')\\s*页)';
const endToken='(?:\\s*[-‐‑‒–—−~～－至到]\\s*(?:(?:p(?:age)?|slide|第)\\s*)?('+digits+')\\s*页?)?';
const marker=new RegExp('^'+pageToken+endToken+'(?=$|[\\s:：|｜.．、/—–·）)\\p{Script=Han}\\-])','iu');
const chapter=new RegExp('^(.{1,90}?)\\s*[（(【\\[]\\s*'+pageToken+endToken+'\\s*[）)】\\]]\\s*[:：]?\\s*(.*)$','iu');

function ordinal(s:string){
  if(/^\d+$/.test(s))return Number(s);
  let n=0,v=0;
  for(const c of s.replace(/两/g,'二')){
    if(c==='十'||c==='百'){n+=(v||1)*(c==='十'?10:100);v=0}
    else v='零一二三四五六七八九'.indexOf(c);
  }
  return n+v;
}
function cleaned(s:string){
  return s.trim().replace(/(?:\*\*|__|\x60)/g,'').replace(heading,'').replace(bullet,'').trim();
}
function label(s:string){
  return s.replace(/^[\s:：|｜.．、/—–·）)\-]+/u,'').replace(/^标题\s*[:：]\s*/u,'').replace(/\s+#+$/,'').trim();
}
const valid=(a:number,b:number)=>Number.isInteger(a)&&a>=1&&a<=b&&b<=maxPages;
function tokens(text:string){
  const list:string[]=[];
  let code=false;
  for(const raw of text.replace(/\r\n?/g,'\n').split('\n')){
    if(/^\s*(?:\x60{3}|~~~)/.test(raw)){code=!code;continue}
    if(code||!raw.trim()||/^\s*(?:>|---+$|___+$|\*\*\*+$)/.test(raw))continue;
    // Several models flatten an entire chapter into a single paragraph.
    // Split only at list boundaries, never at page references inside a source.
    const line=raw.trim().replace(/[０-９]/g,c=>String.fromCharCode(c.charCodeAt(0)-65248));
    if(line.startsWith('|')){list.push(line);continue}
    for(const part of line.split(/[·•‧・●▪◦]\s*(?=(?:\*\*|__)?(?:(?:p(?:age)?|slide)\s*\.?\s*\d|第.{1,4}页|(?:共用|共享|所需|参考|本章)?(?:素材|材料|来源|证据|配图|画面|依据|图源|结论|要点|原稿)))/iu)){
      const value=part.trim();
      if(!value)continue;
      if(source.test(cleaned(value)))list.push(value);
      else list.push(...value.split(/(?<=[。；;！!？?）)])\s*(?=(?:\*\*)?(?:(?:p(?:age)?|slide)\s*\d{1,3}(?:\s|[:：｜|])|第.{1,4}页\s))/iu));
    }
  }
  return list;
}
function titleAndCopy(raw:string,lines:string[],fallback:string):PageSeed{
  const kept=[...lines];
  const titleRow=kept.findIndex(line=>/^标题\s*[:：]/u.test(cleaned(line)));
  const title=label(raw|| (titleRow>=0?cleaned(kept.splice(titleRow,1)[0]):''));
  const parts=title.match(/^(.{1,24}?)(?:[：:。；;｜|]|[ \t]+[—–-]\s+)\s*(.+)$/u);
  let short=parts?parts[1].trim():title.replace(/。$/u,'');
  let lead=parts?.[2].trim();
  if([...short].length>22||!parts&&/[。；，、]/u.test(short)&&short.length>10){
    short=short.split(/[。；，、]/u)[0].trim();
    if([...short].length>22)short=[...short].slice(0,21).join('')+'…';
    lead=title;
  }
  if(lead&&!kept.includes(lead))kept.unshift('结论：'+lead);
  const chunks:string[]=[];
  for(const line of kept){
    if(chunks.length&&(field.test(cleaned(line))||source.test(cleaned(line))))chunks.push('');
    chunks.push(line);
  }
  return {title:short||fallback,body:chunks.join('\n').trim()};
}
function grouped(group:Section){
  const count=group.end-group.start+1;
  const items=group.lines.map(cleaned).filter(Boolean);
  const list=group.label.replace(/^[^：:]{1,18}[:：](?=[^:：]*、)/u,'').split(/\s*(?:、|[；;]|[｜|]| \/ )\s*/u).filter(Boolean);
  if(items.length===count)return items;
  if(list.length===count)return list;
  return [];
}

// Page identity is the explicit number. A chapter describes a range, not an
// additional slide. Specific page text always beats an inferred range slot.
export function numberedPages(text:string):NumberedPage[]{
  if(!text||text.length>1_000_000||!/(?:p(?:age)?|slide)\s*\.?\s*[0-9０-９]|页|^\s*\|/imu.test(text))return [];
  const groups:Section[]=[],exact=new Map<number,Section>();
  let group:Section|undefined,active:Section|undefined;
  let headers:string[]=[];
  function start(a:number,b:number,title:string,table?:string[]){
    if(!valid(a,b)){active=group=undefined;return}
    const row:Section={start:a,end:b,label:label(title),lines:table??[],shared:[]};
    if(b>a){groups.push(row);group=row}
    else{
      if(group&&(a<group.start||a>group.end))group=undefined;
      const prior=exact.get(a);
      if(!prior||prior.label.length+prior.lines.join('').length<row.label.length+row.lines.join('').length)exact.set(a,row);
    }
    active=row;
  }
  for(const raw of tokens(text)){
    const line=cleaned(raw);
    if(!line)continue;
    if(raw.startsWith('|')){
      const cells=raw.replace(/^\||\|$/g,'').replace(/\*\*|__/g,'').split('|').map(c=>c.trim());
      if(/^(?:页码|序号|页面|页数|页|slide|page|#)$/iu.test(cells[0])){headers=cells;continue}
      const key=cells[0].replace(/^(\d{1,3})$/,'P$1'),match=marker.exec(key);
      if(!match||match[0]!==key||!cells[1])continue;
      const a=ordinal(match[1]||match[2]);
      const details=cells.slice(2).map((cell,i)=>{
        const name=headers[i+2]??'';
        return cell&&/素材|依据|来源|证据|画面|结论|配图|版式|布局|设计|讲稿|建议/.test(name)?name+'：'+cell:cell;
      }).filter(Boolean);
      start(a,match[3]?ordinal(match[3]):a,cells[1],details);
      active=undefined;
      continue;
    }
    if(source.test(line)){
      if(group&&(active===group||active?.start===group.end&&!active.lines.some(l=>field.test(cleaned(l)))))group.shared.push(line);
      else active?.lines.push(line);
      continue;
    }
    const section=chapter.exec(line);
    if(section&&!field.test(line)&&!marker.test(line)&&
      (prefix.test(line)||section[4]&&!/[。；：:]/u.test(section[1])&&section[1].length<48)){
      const a=ordinal(section[2]||section[3]);
      start(a,section[4]?ordinal(section[4]):a,section[1].replace(prefix,'')+(section[5]?'：'+section[5]:''));
      continue;
    }
    if(/^p\s*\d+\s*[/、,，]\s*p?\d+/iu.test(line)){
      active?.lines.push(raw);
      continue;
    }
    const found=marker.exec(line);
    if(found&&!/^P\d+\s*(?:分位|百分位|延迟|时延|指标)/i.test(line)){
      const a=ordinal(found[1]||found[2]);
      start(a,found[3]?ordinal(found[3]):a,line.slice(found[0].length));
      continue;
    }
    if(prefix.test(line)||!field.test(line)&&(/^[一二三四五六七八九十]+[、.．]/u.test(line)||/^#{1,3}\s/u.test(raw)||
        /^(?:附录|补充说明|配套材料|下一步|注意事项|参考资料清单|制作建议)(?:[：:\s]|$)/u.test(line))){
      active=group=undefined;
      continue;
    }
    if(active)active.lines.push(raw);
  }
  const pages=new Map<number,NumberedPage>();
  for(const [number,row] of exact)pages.set(number,{number,...titleAndCopy(row.label,row.lines,'第 '+number+' 页')});
  for(const g of groups){
    const entries=grouped(g);
    for(let number=g.start;number<=g.end;number++){
      let page=pages.get(number);
      if(!page){
        const offset=number-g.start;
        const specific=entries[offset];
        const name=g.label||'本组';
        const heading=specific||name+' · '+(offset+1)+'/'+(g.end-g.start+1);
        const common=g.lines.length&&entries.length!==g.lines.length?g.lines:[];
        const lines=specific?common:['本组主题：'+name,...common,'本页内容待补充。'];
        page={number,...titleAndCopy(heading,lines,'第 '+number+' 页')};
        pages.set(number,page);
      }
      for(const material of g.shared)if(!page.body.includes(material))page.body=[page.body,material].filter(Boolean).join('\n\n');
    }
  }
  return [...pages.values()].sort((a,b)=>a.number-b.number);
}
