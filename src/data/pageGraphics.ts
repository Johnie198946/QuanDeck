
import {hashText} from './contentHash';
import type {PageGraphic} from './notePages';

// An imported picture never becomes executable DOM. Apply the same gate to
// chat, task files, saved data, paste, the clipboard and the exported file.
export const svgLimit=512*1024;
export const svgUrl=(source:string)=>'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(source);
export function staticSvg(value:string){
  if(!value||value.length>svgLimit||typeof DOMParser==='undefined')return;
  const svg=value.trim().replace(/^<\?xml\s+[^?]{1,150}\?>\s*/u,'');
  if(!/^<svg\b/.test(svg)||!/<\/svg>$/u.test(svg)||/<[!?]|\\|[\ud800-\udfff]/u.test(svg))return;
  const doc=new DOMParser().parseFromString(svg,'image/svg+xml');
  const root=doc.documentElement;
  const box=root.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number);
  if(root.localName!=='svg'||box?.length!==4||!box.every(Number.isFinite)||box[2]<=0||box[3]<=0||
    box.some(n=>Math.abs(n)>1e7)||doc.getElementsByTagName('*').length>4000)return;
  for(const node of doc.querySelectorAll('*')){
    if(node.namespaceURI!=='http://www.w3.org/2000/svg'||
      !/^(svg|g|title|desc|rect|path|circle|ellipse|line|polyline|polygon|text|tspan|defs|linearGradient|radialGradient|stop|clipPath|marker)$/.test(node.tagName))return;
    for(const attr of node.attributes){
      const name=attr.localName;
      if(attr.prefix||/^(on|style|href|src|base|cursor|filter|externalResourcesRequired)/i.test(name)||/\\|\/\*|(?:javascript|file|data):/i.test(attr.value))return;
      if(/url\s*\(/i.test(attr.value)&&!(
        /^(?:fill|stroke|clip-path|marker-start|marker-mid|marker-end)$/.test(name)&&/^url\(#[\w.-]+\)$/.test(attr.value)))return;
    }
  }
  return svg;
}

export function pageGraphic(value:string,name:string):PageGraphic|undefined{
  const source=staticSvg(value);
  if(!source)return;
  return {id:hashText(source),name:(name.trim().replace(/\.svg$/i,'')||'未命名图形').slice(0,96),source};
}

export function replyGraphics(value:string,name:string){
  if(!/<svg\b/.test(value))return [];
  const pieces=[...value.matchAll(/(?:^|\n)[ \t]*\x60{3}(?:svg|xml|html)?[ \t]*\r?\n([\s\S]*?)\n[ \t]*\x60{3}(?=$|\s)/gi)].map(m=>m[1]);
  if(!pieces.length)pieces.push(value);
  return pieces.flatMap((part,i)=>{
    const graphic=pageGraphic(part,pieces.length>1?name+' '+(i+1):name);
    return graphic?[graphic]:[];
  });
}
