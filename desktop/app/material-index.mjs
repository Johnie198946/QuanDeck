// The index stays inside the authenticated, encrypted QDM1 header. Listing
// never opens the payload, and preview never creates a plaintext file.
import { extname } from 'node:path';

const textTypes=new Set(['csv','json','md','txt']);
const formats={
  jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',gif:'image/gif',
  mp4:'video/mp4',mov:'video/quicktime',mp3:'audio/mpeg',wav:'audio/wav',m4a:'audio/mp4',
};
const clean=value=>value.replace(/[\p{Cc}\p{Cf}\s]+/gu,' ').trim();
const ext=name=>extname(name).toLowerCase().slice(1);

export function materialLabels(value=''){
  if(typeof value!=='string'||value.length>96)throw Error('地点和标签最多写 96 个字。');
  return clean(value);
}

function outline(data){
  const parts=[],seen=new Set();
  let budget=3000;
  function visit(value,depth,key){
    if(value==null||value===''||budget<=0||depth>6)return;
    if(typeof value==='object'){
      const entries=Object.entries(value);
      for(const [name,child] of entries.slice(0,120)){
        if(--budget<0)return;
        visit(child,depth+1,Array.isArray(value)?key:name);
      }
    }else if(typeof value==='string'||typeof value==='number'||typeof value==='boolean'){
      const label=clean((key?key+' ':'')+String(value)).slice(0,140);
      if(!seen.has(label)){seen.add(label);parts.push(label);budget-=label.length;}
    }
  }
  visit(data,0,'');
  return parts.join(' · ');
}

function extract(name,bytes){
  const type=ext(name);
  if(!textTypes.has(type))return '';
  const text=bytes.subarray(0,131072).toString('utf8').replace(/^\uFEFF/u,'');
  if(text.includes('\0')||text.slice(0,-1).includes('\uFFFD'))return '';
  if(type==='json'&&bytes.length<=131072){
    try{return outline(JSON.parse(text));}catch{/* Keep malformed JSON readable as plain text. */}
  }
  return clean(text);
}

export function indexedHeader(base,bytes,tags){
  const labels=materialLabels(tags);
  const meta={...base,...labels&&{labels}};
  const snippet=extract(base.name,bytes);
  if(snippet){
    // Leave room for the existing metadata, escaped quotes and multibyte characters.
    const budget=4096-Buffer.byteLength(JSON.stringify({...meta,snippet:''}));
    let used=0,body='';
    for(const ch of snippet){
      used+=Buffer.byteLength(JSON.stringify(ch))-2;
      if(used>budget||body.length>=1400)break;
      body+=ch;
    }
    if(body)meta.snippet=body;
  }
  const data=Buffer.from(JSON.stringify(meta));
  if(data.length>4096)throw Error('资料索引过长，请缩短文件名或标签。');
  return data;
}

export function readIndex(meta){
  const labels=materialLabels(meta.labels);
  const snippet=meta.snippet??'';
  if(typeof snippet!=='string'||snippet.length>1401||clean(snippet)!==snippet.trim())
    throw Error('资料索引无效，请刷新列表。');
  return {...labels&&{labels},...snippet&&{snippet}};
}

export function materialPreview({name,bytes}){
  const extension=ext(name);
  if(textTypes.has(extension)){
    const max=128*1024;
    return {type:'text',text:bytes.subarray(0,max).toString('utf8'),truncated:bytes.length>max};
  }
  const mime=formats[extension];
  const starts=(value,start=0)=>bytes.subarray(start,start+value.length).toString('latin1')===value;
  const valid={
    'image/jpeg':starts('\xff\xd8\xff'),'image/png':starts('\x89PNG\r\n\x1a\n'),
    'image/gif':starts('GIF87a')||starts('GIF89a'),'image/webp':starts('RIFF')&&starts('WEBP',8),
    'video/mp4':starts('ftyp',4),'video/quicktime':starts('ftyp',4)||starts('moov',4)||starts('mdat',4),
    'audio/mp4':starts('ftyp',4),'audio/wav':starts('RIFF')&&starts('WAVE',8),
    'audio/mpeg':starts('ID3')||(bytes[0]===255&&(bytes[1]&224)===224),
  };
  if(!mime||!valid[mime])throw Error('暂时不能预览此格式，可在项目资料中下载副本。');
  return {type:mime.split('/')[0],src:'data:'+mime+';base64,'+bytes.toString('base64')};
}
