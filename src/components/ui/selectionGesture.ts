/** Leave the browser in charge of selecting text until pointer release has settled. */
export function observeSelectionGesture({
  owns, onStart, onSettle,
}: {
  owns:(target:Element)=>boolean;
  onStart:()=>void;
  onSettle:()=>void;
}) {
  let pointer: number | undefined;
  let frame = 0;
  const down = (event:PointerEvent) => {
    if(!event.isPrimary || event.button!==0 || !(event.target instanceof Element) || !owns(event.target))return;
    cancelAnimationFrame(frame);
    frame=0;
    pointer=event.pointerId;
    onStart();
  };
  const finish = (event:PointerEvent) => {
    if(pointer!==event.pointerId)return;
    pointer=undefined;
    frame=requestAnimationFrame(()=>{
      frame=0;
      onSettle();
    });
  };
  const lostRelease = (event:PointerEvent) => {
    if(event.pointerType==='mouse' && event.buttons===0)finish(event);
  };
  const blur = () => {
    pointer=undefined;
    cancelAnimationFrame(frame);
    frame=0;
  };
  document.addEventListener('pointerdown',down,true);
  document.addEventListener('pointerup',finish,true);
  document.addEventListener('pointercancel',finish,true);
  document.addEventListener('pointermove',lostRelease,true);
  window.addEventListener('blur',blur);
  return {
    active:()=>pointer!==undefined || frame!==0,
    dispose() {
      blur();
      document.removeEventListener('pointerdown',down,true);
      document.removeEventListener('pointerup',finish,true);
      document.removeEventListener('pointercancel',finish,true);
      document.removeEventListener('pointermove',lostRelease,true);
      window.removeEventListener('blur',blur);
    },
  };
}
