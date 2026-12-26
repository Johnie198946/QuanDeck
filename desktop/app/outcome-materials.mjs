import {createKnowledgeFileReader} from './knowledge-attachment-text.mjs';

// Parse static text only. No browser, script execution, network or file URLs.
// The parser handles quoted '>', entity decoding, incomplete markup and nested
// hidden containers without including styles or base64 attributes in excerpts.
export async function outcomeHtmlReader() {
  const {Parser}=await import('htmlparser2');
  const skip=new Set(['head','style','script','noscript','template','svg','canvas','object','iframe','embed','textarea','select']);
  const block=/^(?:address|article|aside|blockquote|br|dd|div|dl|dt|figcaption|figure|footer|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|table|td|th|tr|ul)$/u;
  return html=>{
    const parts=[],stack=[];
    let hidden=0;
    new Parser({
      onopentag(name,attrs){
        const omit=skip.has(name) || 'hidden' in attrs || attrs['aria-hidden']==='true'
          || /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\s*(?:!important\s*)?(?:;|$)/iu.test(attrs.style||'');
        stack.push(omit);
        if(omit)hidden++;
        if(!hidden&&block.test(name))parts.push('\n');
      },
      ontext(value){if(!hidden)parts.push(value.replace(/\s+/gu,' '));},
      onclosetag(name){
        if(!hidden&&block.test(name))parts.push('\n');
        if(stack.pop())hidden--;
      },
    },{decodeEntities:true}).end(html);
    return parts.join('').replace(/[ \t]*\n[\n \t]*/gu,'\n').trim();
  };
}

// Metadata comes from the authoritative project snapshot and its current filings.
// Never resolve a path or a file identifier supplied by a response or renderer.
export async function readOutcomeMaterials(groups,readBytes,signal){
  const readers=new Map(),results=[];
  const seen=new Set();
  const htmlText=groups.some(group=>group.files.some(file=>/\.html?$/iu.test(file.name)))?await outcomeHtmlReader():undefined;
  let remaining=36000,opened=0;
  const size=groups.reduce((sum,item)=>sum+item.files.length,0);
  const allocation=Math.max(900,Math.min(7000,Math.floor(remaining/Math.max(1,size))));
  for(const {sourceId,knowledge,files} of groups){
    if(!readers.has(knowledge))readers.set(knowledge,createKnowledgeFileReader({htmlText,readBytes:id=>readBytes(knowledge,id)}));
    for(const file of files){
      signal?.throwIfAborted();
      const key=JSON.stringify([sourceId,knowledge,file.id]);
      if(seen.has(key))continue;
      seen.add(key);
      const item={sourceId,name:file.name.slice(0,180)};
      if(!remaining||opened>=36){
        results.push({...item,status:'not-read'});
        continue;
      }
      opened++;
      const read=await readers.get(knowledge).read(file);
      const raw=read.text?.replaceAll('\0','').trim();
      if(!raw){results.push({...item,status:read.status||'empty'});continue;}
      const text=raw.slice(0,Math.min(remaining,allocation)).replace(/[\uD800-\uDBFF]$/u,'');
      remaining-=text.length;
      results.push({...item,status:raw.length>text.length?'partial':read.status,text});
    }
  }
  return results;
}
