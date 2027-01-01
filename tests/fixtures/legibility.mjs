import assert from 'node:assert/strict';

// Small text on solid client surfaces. Composite the actual CSS colours so
// color-mix(), translucent ink and ::placeholder opacity are measured alike.
async function textContrast(locator, placeholder=false) {
  await locator.waitFor({state:'visible'});
  return locator.evaluate((el,hint)=>{
    const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
    const read=()=>{
      const [r,g,b]=Array.from(ctx.getImageData(0,0,1,1).data.slice(0,3),c=>{
        const s=c/255;
        return s<=.04045?s/12.92:((s+.055)/1.055)**2.4;
      });
      return .2126*r+.7152*g+.0722*b;
    };
    const paint=color=>{ctx.fillStyle=color;ctx.fillRect(0,0,1,1)};
    const layers=[];
    for(let p=el;p;p=p.parentElement)layers.unshift(getComputedStyle(p).backgroundColor);
    paint('white');
    layers.forEach(paint);
    const background=read();
    const ink=getComputedStyle(el,hint?'::placeholder':null);
    ctx.globalAlpha=Number(ink.opacity);
    paint(ink.color);
    const foreground=read();
    return (Math.max(background,foreground)+.05)/(Math.min(background,foreground)+.05);
  },placeholder);
}

export async function assertLegible(locator, placeholder=false) {
  const ratio=await textContrast(locator,placeholder);
  assert.ok(ratio>=4.5,locator+' contrast '+ratio.toFixed(2)+' is below 4.5');
}
