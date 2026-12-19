import { mountRadial, type RadialKey, type RadialOptions } from './StaggeredRadialMenuEngine.js';

export type RadialProps = RadialOptions & {
  onSelect?: (action:RadialKey)=>void;
  onToggle?: (opened:boolean)=>void;
  onSettled?: (opened:boolean)=>void;
  onReady?: ()=>void;
};
export function createMotionRuntime(node:HTMLElement, props:RadialProps = {}) {
  let current = props;
  const controller = mountRadial(node, current);
  const events = new AbortController();
  const listen = (name:string,run:(e:CustomEvent)=>void) => controller.host.addEventListener(
    'radial-menu-'+name,run as EventListener,{signal:events.signal});
  listen('action',e=>current.onSelect?.(e.detail.action));
  listen('ready',()=>current.onReady?.());
  listen('change',e=>current.onToggle?.(e.detail.opened));
  listen('settled',e=>current.onSettled?.(e.detail.opened));
  return {...controller, update(next:RadialProps){ current=next; controller.update(next) },
    destroy(){events.abort();controller.destroy()}};
}
