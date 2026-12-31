import {zipSync,strToU8} from '../../desktop/app/node_modules/fflate/esm/index.mjs';

// Synthetic, local-only title placeholders, colored text boxes, an embedded
// pixel, and an external relationship which must never be fetched.
export const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
export function slidesFixture(second='讲师安排'){
  const entries={};
  const put=(name,xml)=>{entries['ppt/'+name]=strToU8(xml)};
  const box=(x,y,w,h)=>'<a:xfrm><a:off x="'+x*12700+'" y="'+y*12700+'"/><a:ext cx="'+w*12700+'" cy="'+h*12700+'"/></a:xfrm>';
  const fill=hex=>'<a:solidFill><a:srgbClr val="'+hex+'"/></a:solidFill>';
  const ph='<p:nvSpPr><p:nvPr><p:ph type="title" idx="0"/></p:nvPr></p:nvSpPr>';
  const paragraph=(line,size,hex)=>'<p:txBody><a:p><a:r><a:rPr sz="'+size+'">'+fill(hex)+'</a:rPr><a:t>'+line+'</a:t></a:r></a:p></p:txBody>';
  const picture=key=>'<p:pic><p:blipFill><a:blip r:embed="'+key+'"/></p:blipFill><p:spPr>'+box(760,40,126,8)+'</p:spPr></p:pic>';
  put('presentation.xml','<p:presentation xmlns:r="r" xmlns:p="p"><p:sldIdLst><p:sldId id="255" r:id="a"/><p:sldId id="256" r:id="b"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>');
  put('_rels/presentation.xml.rels','<Relationships><Relationship Id="a" Target="slides/slide2.xml"/><Relationship Id="b" Target="slides/slide1.xml"/></Relationships>');
  put('slideLayouts/slideLayout1.xml','<p:sldLayout><p:cSld><p:spTree><p:sp>'+ph+'<p:spPr>'+box(68,86,820,75)+'</p:spPr></p:sp></p:spTree></p:cSld></p:sldLayout>');
  entries['ppt/media/image.png']=pixel;
  for(const [id,title,body] of [[2,'一把椅子的诞生','用一块旧木料，做一件带得走的作品。'],[1,second,'讲师先演示，随后分组练习。']]){
    put('slides/_rels/slide'+id+'.xml.rels','<Relationships><Relationship Id="1" Type="a/slideLayout" Target="/ppt/slideLayouts/slideLayout1.xml"/><Relationship Id="2" Target="../media/image.png"/><Relationship Id="3" TargetMode="External" Target="https://example.invalid/outside"/></Relationships>');
    put('slides/slide'+id+'.xml','<p:sld><p:cSld><p:bg><p:bgPr>'+fill('F2F5FB')+'</p:bgPr></p:bg><p:spTree>'+picture(2)+picture(3)+
      '<p:sp>'+ph+paragraph(title,4600,'17294A')+'</p:sp>'+
      '<p:sp><p:spPr>'+box(68,194,840,55)+'</p:spPr>'+paragraph(body,2400,'375F93')+'</p:sp>'+
      '<p:sp><p:spPr>'+box(68,376,84,84)+'<a:prstGeom prst="ellipse"/>'+fill('375F93')+'</p:spPr></p:sp>'+
      '<p:sp><p:spPr>'+box(152,414,735,4)+fill('375F93')+'</p:spPr></p:sp>'+
      '</p:spTree></p:cSld></p:sld>');
  }
  return Buffer.from(zipSync(entries));
}
