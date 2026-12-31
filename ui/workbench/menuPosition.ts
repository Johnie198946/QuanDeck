/** Space for an anchored popup in the visible viewport, including the mobile keyboard. */
export function menuSpace(anchor:HTMLElement) {
  const viewport=window.visualViewport;
  const edge=6, gap=4;
  // Viewport coordinates include the window's CSS zoom. Fixed popovers use layout pixels.
  const zoom=document.documentElement.currentCSSZoom||1;
  const left=(viewport?.offsetLeft??0)/zoom+edge, top=(viewport?.offsetTop??0)/zoom+edge;
  const right=left+(viewport?.width??innerWidth)/zoom-2*edge, bottom=top+(viewport?.height??innerHeight)/zoom-2*edge;
  const box=anchor.getBoundingClientRect();
  const rect=zoom===1?box:new DOMRect(box.x/zoom,box.y/zoom,box.width/zoom,box.height/zoom);
  return {left,right,top,bottom,rect,gap,
    above:Math.max(0,rect.top-gap-top),
    below:Math.max(0,bottom-rect.bottom-gap)};
}

export function menuSide(space:ReturnType<typeof menuSpace>,desiredHeight:number) {
  return space.below<desiredHeight && space.above>space.below ? 'above' : 'below';
}

export function menuOffset(space:ReturnType<typeof menuSpace>,width:number,height:number,side:'above'|'below') {
  const {rect,left,right,top,bottom,gap}=space;
  // Keep the same side of the control, flipping to its right edge before clamping horizontally.
  const aligned=rect.left+width<=right?rect.left:rect.right-width;
  return {left:Math.max(left,Math.min(aligned,right-width)),
    top:Math.max(top,Math.min(side==='above'?rect.top-gap-height:rect.bottom+gap,bottom-height))};
}
