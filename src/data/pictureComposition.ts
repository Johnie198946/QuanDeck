import { blobFromBytes } from './blobFromBytes';
import { pictureFonts, type PictureInfo, type PicturePoint, type PictureText } from './notePictureGallery';
import { desktopHost } from '../integration/desktop';
import { readOutputBlob } from './outputFiles';
import { KNOWLEDGE_FILES } from './knowledgeNotes';
import type { OutputAttachment } from './types';

export interface PictureBounds { id:string; left:number; top:number; width:number; height:number }
const bounded=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));
export const normalized=(value:number)=>bounded(value,0,1);
const font=(ctx:CanvasRenderingContext2D,pixels:number,family='system',weight=600)=>{
  ctx.font=weight+' '+pixels+'px '+pictureFonts[family as keyof typeof pictureFonts].css;
};
function textLayer(ctx:CanvasRenderingContext2D,layer:PictureText,w:number,h:number):PictureBounds {
  const size=Math.min(w,h)*layer.size/100, x=w*layer.x,y=h*layer.y;
  font(ctx,size,layer.font,layer.bold?700:400);
  const lines=layer.text.split('\n'),lineHeight=size*1.22;
  const width=Math.min(w,Math.max(size,...lines.map(line=>ctx.measureText(line).width)));
  const left=layer.align==='left'?x:layer.align==='right'?x-width:x-width/2;
  const top=y-lines.length*lineHeight/2;
  if(layer.highlight){ctx.fillStyle=layer.highlight;ctx.fillRect(left-size*.15,top,width+size*.3,lines.length*lineHeight);}
  ctx.textAlign=layer.align;ctx.textBaseline='middle';ctx.fillStyle=layer.color;
  ctx.shadowColor='rgba(0,0,0,.5)';ctx.shadowBlur=size*.11;
  lines.forEach((line,i)=>ctx.fillText(line,x,top+(i+.5)*lineHeight,w));
  ctx.shadowBlur=0;
  return {id:layer.id,left:left/w,top:top/h,width:width/w,height:lineHeight*lines.length/h};
}
function pointBadge(ctx:CanvasRenderingContext2D,pin:PicturePoint,index:number,w:number,h:number):PictureBounds {
  const r=Math.min(w,h)*.031, x=pin.x*w,y=pin.y*h;
  ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI);ctx.fillStyle='#0969c7';ctx.fill();
  ctx.strokeStyle='#fff';ctx.lineWidth=Math.max(1,r*.14);ctx.stroke();
  ctx.fillStyle='#fff';font(ctx,r*1.18);ctx.textBaseline='middle';ctx.textAlign='center';ctx.fillText(String(index+1),x,y+r*.04);
  return {id:pin.id,left:(x-r)/w,top:(y-r)/h,width:2*r/w,height:2*r/h};
}
export function paintPicture(canvas:HTMLCanvasElement,img:HTMLImageElement,info:PictureInfo,limit=1800) {
  const ratio=Math.min(limit/Math.max(img.naturalWidth,img.naturalHeight),1);
  const w=canvas.width=Math.max(1,Math.round(img.naturalWidth*ratio)),h=canvas.height=Math.max(1,Math.round(img.naturalHeight*ratio));
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('无法读取图像画布。');
  ctx.drawImage(img,0,0,w,h);
  const bounds=info.layers.map(layer=>textLayer(ctx,layer,w,h));
  if(info.titlePosition==='inside' && info.title){
    const s=Math.min(w,h)*.044,pad=s*.55;
    font(ctx,s);ctx.textAlign='left';ctx.textBaseline='middle';
    const width=Math.min(w-pad*4,ctx.measureText(info.title).width);
    ctx.fillStyle='rgba(13,18,23,.72)';ctx.fillRect(pad,h-pad*2-s,width+pad*2,s+pad);
    ctx.fillStyle='white';ctx.fillText(info.title,pad*2,h-pad*1.5-s/2,width);
  }
  info.pins.forEach((pin,i)=>bounds.push(pointBadge(ctx,pin,i,w,h)));
  return bounds;
}
export function loadPicture(url:string) {
  return new Promise<HTMLImageElement>((resolve,reject)=>{
    const image=new Image();image.onload=()=>resolve(image);
    image.onerror=()=>reject(Error('当前环境无法解码这张图片。'));image.src=url;
  });
}
function wrapLine(context:CanvasRenderingContext2D,text:string,width:number) {
  const lines:string[]=[];let line='';
  for(const character of text){
    if(character==='\n' || line && context.measureText(line+character).width>width){lines.push(line);line='';}
    if(character!=='\n')line+=character;
  }
  if(line)lines.push(line);
  return lines;
}
export async function renderPictureReference(noteId:string,file:OutputAttachment,info:PictureInfo):Promise<File> {
  const host=desktopHost();
  let blob:Blob;
  if(host?.readKnowledgePicturePreview && /hei[cf]/i.test(file.type+' '+file.name)){
    blob=blobFromBytes(await host.readKnowledgePicturePreview(noteId,file.id,true), 'image/jpeg');
  }else if(host?.readKnowledgeImage){
    blob=blobFromBytes(await host.readKnowledgeImage(noteId,file.id), file.type);
  }else blob=await readOutputBlob(KNOWLEDGE_FILES,file.id);
  const url=URL.createObjectURL(blob);
  try {
    const img=await loadPicture(url),scene=document.createElement('canvas');paintPicture(scene,img,info,2200);
    // An exported screenshot must carry its numbered descriptions even outside QuanDeck.
    const result=document.createElement('canvas');
    result.width=Math.max(scene.width,480);
    const scale=Math.min(result.width/scene.width,2200/scene.height),width=Math.round(scene.width*scale),height=Math.round(scene.height*scale);
    const ctx=result.getContext('2d');if(!ctx)throw Error('无法保存引用图。');
    const s=bounded(result.width*.023,16,34),padding=s;
    font(ctx,s,'system',450);
    const captions=[...(info.titlePosition==='outside'?[info.title]:[]),info.description,...info.pins.map((pin,i)=>(i+1)+' · '+pin.text)].filter(Boolean);
    const lines=captions.flatMap(text=>wrapLine(ctx,text,result.width-padding*2));
    result.height=height+(lines.length?Math.ceil(lines.length*s*1.45+padding*2):0);
    ctx.fillStyle='#fff';ctx.fillRect(0,0,result.width,result.height);ctx.drawImage(scene,(result.width-width)/2,0,width,height);
    font(ctx,s,'system',450);ctx.textBaseline='top';ctx.fillStyle='#17212b';
    lines.forEach((line,i)=>ctx.fillText(line,padding,height+padding+i*s*1.45));
    const output=await new Promise<Blob>((resolve,reject)=>result.toBlob(value=>value?resolve(value):reject(Error('无法导出引用图。')),'image/png'));
    return new File([output],(info.title.replace(/[/\\:*?"<>|]/g,'-')||'图片')+' · 标注.png',{type:'image/png'});
  }finally{URL.revokeObjectURL(url);}
}
