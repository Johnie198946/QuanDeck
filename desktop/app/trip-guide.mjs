import {Parser} from 'htmlparser2';
import {address,createShareReader,shareTarget} from './shared-preview.mjs';
import {readShareDocument,blockedPage} from './share-metadata.mjs';

const skip=/^(?:head|nav|aside|footer|script|style|svg|form|dialog|button|iframe|template|noscript)$/u;
const breaks=/^(?:h[1-6]|p|br|div|li|section|blockquote|tr|figure|figcaption|hr|article)$/u;
const noise=/(?:^|[\s_-])(?:adverts?|ads?|comments?|recommen(?:d|ded|dations)|related|sidebar|share-buttons|cookie-banner|toolbar|pagination|menu)(?:[\s_-]|$)/iu;
const decorative=/(?:^|[\s/_.-])(?:avatar|favicon|logo|emoji|sprite|spacer|tracker|pixel|qr[-_]?code|loading|placeholder|icon|banner-ad)(?:[\s/_.-]|$)/iu;
const lines=text=>text.split(/\r?\n/u).map(line=>line.replace(/[\s\u0000-\u001f]+/gu,' ').trim()).filter(Boolean).join('\n');

function imageSource(a){
  if([a.width,a.height].some(v=>/^\d+(?:px)?$/u.test(v)&&parseInt(v,10)<70))return;
  if(decorative.test([a.class,a.alt,a.id].join(' ')))return;
  const set=(a['data-srcset']||a.srcset||'').split(',').slice(0,10).map(s=>s.trim().split(/\s+/u)[0]);
  return [a['data-src'],a['data-original'],a['data-lazy-src'],a['data-actualsrc'],a['data-original-src'],set.at(-1),a.src]
    .find(v=>v&&v.length<=4096&&!/^(?:data:|blob:)/iu.test(v)&&!decorative.test(v));
}

// Stream untrusted markup as inert text. Choose one content region, preferring
// a publisher's article body over the main column and the whole document.
function articleContent(html){
  const stack=[],regions=[{rank:0,text:'',images:[]}];
  let hidden=0,heading=0,title='';
  function append(value){
    for(const region of regions)if(region.text.length<55000)region.text+=value;
  }
  const best=[];
  const parser=new Parser({
    onopentag(tag,a){
      const key=[a.id,a.class].join(' ');
      const ignore=hidden||skip.test(tag)||noise.test(key)||a.hidden!==undefined||a['aria-hidden']==='true'||
        /(?:^|;)\s*display\s*:\s*none/iu.test(a.style||'');
      if(ignore){hidden++;stack.push(null);return}
      const rank=a.id==='js_content'||a.itemprop==='articleBody'||/\b(?:article-content|post-content|entry-content|rich_media_content|article-body)\b/iu.test(key)?3:
        tag==='article'?2:tag==='main'||a.role==='main'?1:0;
      const region=rank>regions.at(-1).rank;
      if(region)regions.push({rank,text:'',images:[]});
      const head=tag==='h1'&&!title;
      if(head)heading++;
      stack.push({region,head});
      if(breaks.test(tag))append('\n');
      if(tag==='img'||tag==='source'&&a.srcset){
        const src=imageSource(a);
        if(src)for(const row of regions)if(row.images.length<32&&!row.images.includes(src))row.images.push(src);
      }
    },
    ontext(value){
      if(hidden)return;
      if(heading&&title.length<180)title+=value;
      append(value.replace(/\s+/gu,' '));
    },
    onclosetag(tag){
      const frame=stack.pop();
      if(!frame){if(hidden)hidden--;return}
      if(frame.head)heading--;
      if(breaks.test(tag))append('\n');
      if(frame.region){
        const row=regions.pop();
        const score=row.text.trim().length+row.images.length*30;
        if(score>(best[row.rank]?.score??0))best[row.rank]={...row,score};
      }
    },
  });
  parser.end(html);
  const section=best[3]||best[2]||best[1]||regions[0];
  return {title:lines(title).slice(0,180),text:lines(section.text),images:section.images};
}

export function guideDocument(page){
  const {url,platform:{name},response}=page;
  if(response?.bytes)throw Error('请粘贴攻略网页链接。');
  const plain=response?.type?.startsWith('text/plain');
  const info=page.info??(plain?{}:readShareDocument(response.text,name,url,true));
  if(info.blocked)throw Error('此页面需要登录或验证。');
  const social=name==='小红书'||name==='抖音';
  const article=plain?{text:lines(response.text),images:[]}:social?{images:[]}:articleContent(response.text);
  const title=(info.heading||article.title||info.title||'').trim().slice(0,180);
  let body=lines(info.body||article.text||'');
  if(body===title||body.startsWith(title+'\n'))body=body.slice(title.length).trim();
  const summary=!body&&!!info.description;
  if(summary)body=info.description;
  if(blockedPage(title,name)||!title&&blockedPage(body,name))throw Error('此页面需要登录或验证。');
  const images=info.gallery?.length?info.gallery:social?info.covers:
    [...article.images,...info.declared??[]];
  return {title:title||body.split('\n')[0].slice(0,70)||url.hostname,body:body.slice(0,50000),summary,
    partial:body.length>50000||images.length>12,images};
}

export function createTripGuideReader(options={}){
  const {load,thumbnail}=createShareReader(options);
  const active=new Map();
  async function read(url,platform){
    const signal=AbortSignal.timeout(16000);
    const page=await load(url,platform,false,signal);
    const guide=guideDocument(page);
    const candidates=new Map();
    for(const src of guide.images){
      try{
        const target=address(new URL(src,page.url).href,page.platform,true);
        candidates.set(target.href,target);
      }catch{/* Only validated HTTPS image sources are eligible. */}
      if(candidates.size>=16)break;
    }
    const urls=[...candidates.values()],results=[];
    let next=0;
    async function worker(){
      while(next<urls.length&&!signal.aborted){
        const i=next++;
        try{
          const attempt=AbortSignal.any([signal,AbortSignal.timeout(3800)]);
          const {response}=await load(urls[i],page.platform,true,attempt);
          results[i]=await thumbnail(response.bytes);
        }catch{/* A missing image must not discard a readable article. */}
      }
    }
    await Promise.all(Array.from({length:Math.min(urls.length,3)},worker));
    const images=[...new Set(results.filter(Boolean))].slice(0,12);
    if(!guide.body&&!images.length)throw Error('未读到公开图文。');
    return {...guide,images,partial:guide.partial||urls.length>results.filter(Boolean).length};
  }
  return async raw=>{
    const {url,platform}=shareTarget(raw);
    if(active.has(url.href))return active.get(url.href);
    if(active.size>=3)throw Error('请稍后重试。');
    const job=read(url,platform).finally(()=>active.delete(url.href));
    active.set(url.href,job);
    return job;
  };
}
