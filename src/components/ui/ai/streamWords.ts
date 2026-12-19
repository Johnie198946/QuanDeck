// Adapted from Rare UI (https://rareui.com) for QuanDeck.
// Copyright (c) 2026 Swami Malode. See RARE-UI-LICENSE.txt.
import {replyWordEnds} from './streamPacing';

type Node = {
  type?: string;
  tagName?: string;
  value?: string;
  position?: {start?:{offset?:number}; end?:{offset?:number}};
  properties?: Record<string,unknown>;
  children?: Node[];
};

// Bound the animated tail even when an entire report arrives at once.
// A moving 512-character cut would remount spans on every delta. Use pages.
export function words(text:string, start=0, recent=0) {
  const skip = Math.min(text.length, Math.max(0,recent-start));
  if (skip===text.length) return [{end:start+skip, text, ink:false}];
  let from = skip;
  // Avoid splitting a supplementary character at the boundary.
  if (from && /[\uDC00-\uDFFF]/.test(text[from])) from--;
  const base = from;
  const parts = base ? [{end:start+base,text:text.slice(0,base),ink:false}] : [];
  for (const offset of replyWordEnds(text.slice(base))) {
    const end = base+offset;
    parts.push({end:start+end,text:text.slice(from,end),ink:true});
    from = end;
  }
  return parts;
}

export function tailStart(length:number) {
  return Math.max(0, (Math.floor(length/256)-2)*256);
}

// Only decorate parsed text. Leave code strings, URLs, HTML and chart inputs
// intact for their normal renderers. No writes to React-owned text nodes.
export function rehypeStreamWords() {
  return (tree:Node,file:{value:unknown}) => {
    if (typeof file.value!=='string') return;
    const recent=tailStart(file.value.length);
    let last:Node|undefined;
    function visit(node:Node) {
      if (!node.children) return;
      if (node.tagName==='pre' || node.tagName==='code') { last=undefined; return; }
      node.children=node.children.flatMap((child):Node[]=>{
        if (child.type!=='text') {visit(child);return [child];}
        if (!child.value?.trim() || (child.position?.end?.offset??0)<recent) return [child];
        last=node;
        return words(child.value,child.position?.start?.offset,recent).map(({text,end,ink})=>
          ink ? {type:'element',tagName:'span',properties:{'data-qd-token':end},children:[{type:'text',value:text}]}
            : {type:'text',value:text});
      });
    }
    visit(tree);
    last?.children?.push({type:'element',tagName:'span',properties:{'data-slot':'streaming-response-caret','aria-hidden':'true'},children:[]});
  };
}
