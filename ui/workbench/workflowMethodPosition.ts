// The form is a full-size surface below a scaled card. Recheck after layout settles
// so the canvas's own reveal of a newly inserted node cannot crop its editor.
export function revealMethodEditor(frame:HTMLElement,panel:HTMLElement) {
  let pending=0;
  function fit() {
    const view=frame.getBoundingClientRect(), rect=panel.getBoundingClientRect();
    const inset=view.width<400 ? 0 : parseFloat(getComputedStyle(frame).paddingLeft)||0;
    const left=view.left+inset+8,right=view.right-8;
    const top=view.top+8,bottom=view.bottom-47;
    const dx=rect.left<left ? rect.left-left : Math.max(0,rect.right-right);
    const dy=rect.top<top ? rect.top-top : Math.max(0,rect.bottom-bottom);
    if (Math.abs(dx)>.5 || Math.abs(dy)>.5)frame.scrollBy(dx,dy);
  }
  function schedule() {
    cancelAnimationFrame(pending);
    pending=requestAnimationFrame(()=>{
      fit();
      pending=requestAnimationFrame(fit);
    });
  }
  const resize=new ResizeObserver(schedule);
  resize.observe(frame);
  resize.observe(panel);
  if(!panel.contains(document.activeElement))panel.focus({preventScroll:true});
  schedule();
  return ()=>{cancelAnimationFrame(pending);resize.disconnect();};
}
