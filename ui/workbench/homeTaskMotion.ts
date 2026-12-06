import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import './home-interaction.css';

const enter = 'cubic-bezier(.12,.76,.19,1)';
const retract = 'cubic-bezier(.55,.04,.83,.4)';
const duration = 420;
const reduced = () => document.documentElement.dataset.motion === 'reduced' || matchMedia('(prefers-reduced-motion:reduce)').matches;

export function findTaskOrigin(key: string) {
  const candidates = Array.from(document.querySelectorAll<HTMLElement>('[data-home-card]'));
  return candidates.find(node => node.dataset.homeCard === key && node.getClientRects().length > 0);
}

export function useTaskDrawer(dialog: RefObject<HTMLDialogElement | null>, origin: HTMLElement | undefined) {
  const [expanded,setExpanded] = useState(false);
  const ghost = useRef<HTMLElement | null>(null);
  const entering = useRef<Animation | null>(null);
  useLayoutEffect(() => () => {
    ghost.current?.remove();
    entering.current?.cancel();
    const opener=origin?.matches('button') ? origin : origin?.querySelector<HTMLElement>('.qr-tile-open,.qr-work-row');
    if (opener) requestAnimationFrame(()=>{
      if (opener.isConnected && opener.getClientRects().length && document.activeElement===document.body && !document.querySelector('dialog:modal')) {
        opener.focus({preventScroll:true});
      }
    });
  }, [origin]);
  useLayoutEffect(() => {
    const node = dialog.current;
    if (!expanded || !node) return;
    node.querySelector<HTMLElement>('[aria-label="关闭任务详情"]')?.focus({preventScroll:true});
    if (!reduced()) entering.current = node.animate([{transform:'translateX(calc(100% + 16px))'},{transform:'translateX(0)'}],
      {duration,easing:enter});
  }, [expanded,dialog]);

  function open() {
    const node = dialog.current;
    if (!node || expanded) return;
    const from = node.getBoundingClientRect(), to = origin?.getBoundingClientRect();
    if (!reduced() && origin?.isConnected && to && to.width && to.height) {
      const copy = document.createElement('div');
      copy.className = 'qhb-dialog qr-task-return'; copy.setAttribute('open',''); copy.setAttribute('aria-hidden','true');
      copy.setAttribute('popover','manual'); copy.inert = true;
      Array.from(node.children).forEach(child => copy.append(child.cloneNode(true)));
      copy.querySelectorAll('[id]').forEach(element=>element.removeAttribute('id'));
      copy.querySelectorAll('[autofocus]').forEach(element=>element.removeAttribute('autofocus'));
      Object.assign(copy.style,{left:from.x+'px',top:from.y+'px',width:from.width+'px',height:from.height+'px'});
      document.body.append(copy); copy.showPopover(); ghost.current = copy;
      const transform = 'translate('+(to.x-from.x)+'px,'+(to.y-from.y)+'px) scale('+(to.width/from.width)+','+(to.height/from.height)+')';
      const animation = copy.animate([{transform:'none',opacity:1},{transform,opacity:.18}],{duration,easing:retract,fill:'forwards'});
      animation.onfinish = animation.oncancel = () => {copy.remove(); if (ghost.current===copy) ghost.current=null;};
    }
    setExpanded(true);
  }
  return {expanded,open};
}
