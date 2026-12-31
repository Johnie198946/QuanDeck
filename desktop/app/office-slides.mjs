import {slideImage} from './slide-images.mjs';

export function presentationPreview(entries,visual,tools) {
  const {parseXml,presentationParser,one,attr,children,textOf,packagePath}=tools;
  if (!entries['ppt/presentation.xml']) throw new Error('幻灯片内容无效');
  const presentation = children(parseXml(entries['ppt/presentation.xml'], presentationParser), 'presentation')[0];
  const listed = children(one(presentation?.presentation, 'sldIdLst'), 'sldId');
  const relations = children(one(parseXml(entries['ppt/_rels/presentation.xml.rels']), 'Relationships'), 'Relationship');
  const slides=[],frames=[],pictures=[],imageIds=new Map(),layouts=new Map();
  const size = children(presentation?.presentation, 'sldSz')[0];
  const width=Number(attr(size,'cx')),height=Number(attr(size,'cy'));
  const ratio=width/height;
  const show=visual && width>0 && height>0 && ratio>0.15 && ratio<7;
  let clipped=false;
  const relationAttribute = Object.keys(presentation?.[':@'] ?? {})
    .find(key => key.startsWith('@_xmlns:') && /\/relationships$/.test(attr(presentation, key.slice(2)) ?? ''));
  const relationName = (relationAttribute?.slice('@_xmlns:'.length) || 'r') + ':id';
  for (const item of listed.slice(0, 80)) {
    const link = relations.find(node => attr(node, 'Id') === attr(item, relationName));
    if (!link || attr(link, 'TargetMode') === 'External') continue;
    const target = attr(link, 'Target') || '';
    const file = packagePath('ppt', target);
    if (!/^ppt\/slides\/slide\d+\.xml$/.test(file) || !entries[file]) continue;
    const slide = one(parseXml(entries[file]), 'sld');
    const content=one(slide,'cSld'), tree=one(content,'spTree');
    const lines=[];
    function readText(shapes) {
      for (const node of shapes) {
        if (node.grpSp) readText(node.grpSp);
        for (const item of children(one(node.sp,'txBody'),'p')) {
          const line=textOf(item.p).trim();
          if (!line) continue;
          if (lines.length>=100 || line.length>2000) clipped=true;
          if (lines.length<100) lines.push(line.slice(0,2000));
        }
      }
    }
    readText(tree);
    slides.push(lines);
    if (show) {
      try { frames.push(slideFrame({entries,file,width,height,content,tree,pictures,imageIds,layouts},tools)); }
      catch { frames.push(null); } // Optional drawing metadata must never hide usable text.
    }
  }
  if (!slides.length) throw new Error('没有可预览的幻灯片');
  return {kind:'slides',slides,truncated:clipped || listed.length>slides.length,
    ...frames.some(Boolean)?{pictures,frames,note:'简化预览，字体、图表和布局以原件为准。'}:
      {note:'可按页阅读文字，完整排版请打开原文件。'}};
}
// Build inert, normalized drawing data only. No XML, author CSS, filesystem
// paths, or external relationships can reach the rendering surface.
function slideFrame({entries,file,width,height,content,tree,pictures,imageIds,layouts},{parseXml,one,attr,children,textOf,packagePath}) {
  const rels=children(one(parseXml(entries[file.replace('slides/','slides/_rels/')+'.rels']),'Relationships'),'Relationship');
  const target=relation=>!relation || attr(relation,'TargetMode')==='External'?'':packagePath('ppt/slides',attr(relation,'Target')||'');
  const layoutFile=target(rels.find(link=>/\/slideLayout$/.test(attr(link,'Type'))));
  let layout=[];
  if (/^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(layoutFile) && entries[layoutFile]) {
    if(!layouts.has(layoutFile))layouts.set(layoutFile,one(one(parseXml(entries[layoutFile]),'sldLayout'),'cSld'));
    layout=layouts.get(layoutFile);
  }
  const shapes=children(one(layout,'spTree'),'sp');
  const marker=sp=>children(one(one(sp,'nvSpPr'),'nvPr'),'ph')[0];
  const color=(nodes)=>{
    const solid=one(nodes,'solidFill');
    const value=attr(children(solid,'srgbClr')[0],'val');
    if (/^[a-f0-9]{6}$/i.test(value??'')) return '#'+value;
    const scheme=attr(children(solid,'schemeClr')[0],'val');
    if (/^(bg1|lt1)$/.test(scheme)) return '#ffffff';
    if (/^(tx1|dk1)$/.test(scheme)) return '#161b27';
  };
  const background=src=>color(one(one(src,'bg'),'bgPr'));
  const layers=[];
  const imageIndex=nodes=>{
    const key=attr(children(one(nodes,'blipFill'),'blip')[0],'embed');
    if (!key) return;
    const source=target(rels.find(link=>attr(link,'Id')===key));
    if (!/^ppt\/media\/[^/]+\.(png|jpe?g)$/i.test(source)) return;
    if (!imageIds.has(source)) {
      const image=slideImage(entries[source]);
      if (!image) return;
      imageIds.set(source,pictures.push(image)-1);
    }
    return imageIds.get(source);
  };
  function draw(nodes,offsetX=0,offsetY=0,mulX=1,mulY=1) {
    for (const node of nodes) {
      if (layers.length>=240) return;
      const shape=node.sp??node.pic??node.grpSp;
      if (!shape) continue;
      const ph=marker(shape);
      const parent=ph && shapes.find(s=>(attr(marker(s.sp),'idx')??'0')===(attr(ph,'idx')??'0'))?.sp;
      const props=one(shape,node.grpSp?'grpSpPr':'spPr'),base=one(parent,'spPr');
      const transform=one(one(props,'xfrm').length?props:base,'xfrm');
      const off=children(transform,'off')[0],ext=children(transform,'ext')[0];
      if (!off||!ext) continue;
      const x=offsetX+Number(attr(off,'x'))*mulX,y=offsetY+Number(attr(off,'y'))*mulY;
      const w=Number(attr(ext,'cx'))*mulX,h=Number(attr(ext,'cy'))*mulY;
      const box={x:x/width,y:y/height,w:w/width,h:h/height};
      if (!(w>0 && h>0) || !Object.values(box).every(n=>Number.isFinite(n)&&Math.abs(n)<=6)) continue;
      if (node.grpSp) {
        const ch=children(transform,'chOff')[0],size=children(transform,'chExt')[0];
        const sx=w/Number(attr(size,'cx')),sy=h/Number(attr(size,'cy'));
        draw(node.grpSp,x-Number(attr(ch,'x'))*sx,y-Number(attr(ch,'y'))*sy,sx,sy);
        continue;
      }
      if (node.pic) {
        const image=imageIndex(shape);
        if (image!==undefined) layers.push({...box,kind:'picture',image});
        continue;
      }
      const body=one(shape,'txBody'), p=one(body,'p'), run=children(one(p,'r'),'rPr')[0];
      const text=children(body,'p').slice(0,40).map(r=>textOf(r.p)).join('\n').trim().slice(0,4000);
      const inherited=one(parent,'txBody');
      const defaults=one(one(inherited,'lstStyle'),'lvl1pPr');
      const font=children(defaults,'defRPr')[0]??children(one(p,'pPr'),'defRPr')[0];
      const align=attr(children(p,'pPr')[0],'algn')??attr(children(one(inherited,'lstStyle'),'lvl1pPr')[0],'algn');
      const anchor=attr(children(body,'bodyPr')[0],'anchor')??attr(children(inherited,'bodyPr')[0],'anchor');
      const type=attr(children(props,'prstGeom')[0],'prst');
      const fill=color(props), stroke=color(one(props,'ln'));
      if (!text&&!fill&&!stroke) continue;
      const title=/^(?:title|ctrTitle)$/.test(attr(ph,'type'));
      const size=Number(attr(run,'sz')??attr(font,'sz')??(title?3000:1600))*127*mulY/width;
      layers.push({...box,kind:'box',text,fill,stroke,
        color:color(run?.rPr)??color(font?.defRPr)??'#161b27',
        size:size>0&&size<.35?size:.018,bold:/^(1|true)$/.test(attr(run,'b')??attr(font,'b')??(title?'1':'0')),
        radius:type==='ellipse'?50:type==='roundRect'?8:0,
        align:align==='ctr'?'center':align==='r'?'right':'left',
        anchor:anchor==='ctr'?'center':anchor==='b'?'flex-end':'flex-start'});
    }
  }
  draw(tree);
  if (!layers.length) return null;
  return {ratio:width/height,background:background(content)??background(layout)??'#ffffff',layers};
}
