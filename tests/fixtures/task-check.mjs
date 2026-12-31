import assert from 'node:assert/strict';

// Use the same visual contract for the home task, place and image buttons.
// Wait for the icon only. The row may also have an unrelated running halo.
export async function assertTaskCheck(control, checked) {
  const state=await control.evaluate(async button=>{
    const icon=button.querySelector('.qh-check-icon');
    const ring=icon.querySelector('.qh-check-ring');
    const tick=icon.querySelector('.qh-check-tick');
    const fill=icon.querySelector('.qh-check-fill');
    await Promise.allSettled(icon.getAnimations({subtree:true}).map(a=>a.finished));
    return {
      mark:icon.dataset.filled,checked:button.getAttribute('aria-checked')??button.getAttribute('aria-pressed'),
      target:button.getAttribute('role')==='checkbox'?[button.offsetWidth,button.offsetHeight]:null,
      size:[getComputedStyle(icon).width,getComputedStyle(icon).height],
      dashed:parseFloat(ring.getAttribute('stroke-dasharray'))===1,
      ring:getComputedStyle(ring).opacity,tick:getComputedStyle(tick).opacity,
      stroke:getComputedStyle(tick).stroke,fill:getComputedStyle(fill).fill,
      scale:new DOMMatrix(getComputedStyle(fill).transform).a
    };
  });
  assert.equal(state.checked,String(checked));
  assert.equal(state.mark,state.checked);
  if(state.target)assert.deepEqual(state.target,[32,32]);
  assert.deepEqual(state.size,['22px','22px']);
  assert.equal(state.dashed,true);
  assert.equal(state.ring,checked?'0':'1');
  assert.equal(state.tick,checked?'1':'0');
  assert.equal(state.scale,checked?1:0);
  assert.equal(state.fill,'rgb(149, 131, 184)');
  assert.equal(state.stroke,'rgb(255, 255, 255)');
}
