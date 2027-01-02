import {escapeText as esc} from './sentencePublication';

// These are static printing materials supplied by the app, never note media.
export type FieldPaper={mist:string;ink:string};

export function fieldResources(paper?:FieldPaper){
  const mist=paper?.mist,ink=paper?.ink;
  const backdrop=mist&&/^data:image\/webp;base64,[a-z0-9+/]+={0,2}$/i.test(mist)?mist:'';
  const face=ink&&/^data:font\/woff2;base64,[a-z0-9+/]+={0,2}$/i.test(ink)?ink:'';
  return {
    backdrop,face,
    css:(face?'@font-face{font-family:FieldInk;src:url("'+face+'") format("woff2");font-style:normal;font-weight:400;font-display:swap}':'')+
      (backdrop?'.journal[data-layout=field]{--forest:url("'+backdrop+'")}':'')
  };
}

// Vertical Chinese titles read from right to left. Never split a place name
// in the middle or turn flight numbers, dates or an entire sentence on end.
export function fieldTitle(raw:string){
  const title=raw.trim();
  const short=(s:string)=>/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}々ー]{1,8}$/u.test(s);
  const pair=title.match(/^(.+?)(\s*[·・，、｜|—]\s*|\s+)(.+)$/u);
  if(pair&&short(pair[1])&&short(pair[3])){
    return '<h1 class="field-columns" aria-label="'+esc(title)+'"><span>'+esc(pair[1])+'</span><i>'+esc(pair[2])+'</i><span>'+esc(pair[3])+'</span></h1>';
  }
  return '<h1'+(short(title)?' class="field-columns"':'')+'><span>'+esc(title)+'</span></h1>';
}

const menuIcon='<svg width="25" height="20" viewBox="0 0 24 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4">'+
  '<path d="M1 3Q12 4 22 2"/><path d="M3 10Q12 11 23 9"/><path d="M1 17Q12 18 21 16"/></svg>';

export function fieldCover(title:string,meta:string,contents:boolean){
  const line=meta.split('　/　').map(value=>/^\d{4}-\d{2}-\d{2}(?: — \d{4}-\d{2}-\d{2})?$/.test(value)?
    '<time>'+esc(value)+'</time>':'<em>'+esc(value)+'</em>').join('<i aria-hidden="true">　/　</i>');
  const menu=contents?'<a class="field-menu" href="#chapters" id="open-contents" aria-controls="chapters">目录'+menuIcon+'</a>':'';
  return '<div class="field-brand">山野图志</div>'+menu+
    '<div class="mast">'+fieldTitle(title)+'<span>'+line+'</span></div>';
}

// The same approved images and destinations as the place directory. Limit
// duplicated bytes and do not reach out for any new media for this strip.
export type FieldImage={name:string;src:string;position:number};
export function fieldStrip(pictures:FieldImage[]){
  if(pictures.length<2)return '';
  return '<div class="field-strip">'+pictures.map(({name,src,position},i)=>
    '<a href="#site'+position+'"><img alt="" loading="lazy" referrerpolicy="no-referrer" src="'+src+'">'+
    '<i aria-hidden="true">'+['一','二','三'][i]+'</i><span'+(/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}々ー]{1,8}$/u.test(name)?' class="upright"':'')+'>'+esc(name)+'</span></a>'
  ).join('')+'</div>';
}

// A fragment changes the visible state in both the sandbox and an offline
// file. Selecting a chapter closes the drawer without a script or a network.
export function fieldDrawer(days:string,overview:string|undefined,wishes:boolean,sites:boolean,costs:boolean){
  const index=days?'每日行程':wishes?'想去清单':'地点指南';
  return '<div class="field-drawer" id="chapters" role="navigation" aria-label="手记目录" tabindex="-1">'+
    '<a class="field-shade" href="#open-contents" tabindex="-1" aria-label="收起目录"></a>'+
    '<div class="field-sheet"><a class="field-close" href="#open-contents" aria-label="关闭目录">'+menuIcon+'</a>'+
    '<a class="field-summary" href="#contents">'+index+'<span aria-hidden="true">↘</span></a>'+
    (overview?'<a href="#overview">'+esc(overview)+'</a>':'')+
    (days&&wishes?'<a href="#wishes">还想去</a>':'')+
    (sites&&(days||wishes)?'<a href="#places">地点指南</a>':'')+
    (costs?'<a href="#expenses">费用参考</a>':'')+
    (days?'<div class="field-days">'+days+'</div>':'')+'</div></div>';
}

export const fieldPlayback='<label class="field-pause" title="暂停或继续播放封面">'+
  '<input type="checkbox" aria-label="暂停封面动效"><span aria-hidden="true"></span></label>';

// A rotation is eligible only when the actual cover also appears in the
// approved spread. No new linked requests, album covers or uncredited shots.
export function fieldReel(pictures:FieldImage[],bytes:number,cover:string,position:number){
  const first=pictures.find(p=>p.position===position&&p.src===cover);
  if(!first||!first.src.startsWith('data:'))return '';
  const shots=[first];
  for(const p of pictures){
    if(p===first||!p.src.startsWith('data:')||p.src.length>bytes)continue;
    shots.push(p);
    bytes-=p.src.length;
  }
  if(shots.length<2)return '';
  const frames=shots.map((p,i)=>'<div data-shot="'+i+'"><img alt="'+esc(p.name)+'" src="'+p.src+'"></div>').join('');
  const captions=shots.map((p,i)=>'<a class="field-caption" data-shot="'+i+'" href="#site'+p.position+'">'+esc(p.name)+' ↗</a>').join('');
  return '<div class="field-frames" data-count="'+shots.length+'">'+frames+'</div>'+captions;
}
