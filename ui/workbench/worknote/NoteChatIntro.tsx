import {memo, useEffect, useRef} from 'react';
import {useReducedEffects} from '../../../src/components/ui/useReducedEffects';
import {viewportObserver} from '../../../src/components/ui/viewport';
import {chatHalo} from './chatHalo';
import './note-chat-intro.css';

const observe = viewportObserver('0px');
const frameTime = 1000 / 30;

const ChatHalo = memo(function ChatHalo() {
  const host = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedEffects();
  useEffect(() => {
    const node = host.current;
    const ctx = node?.getContext('2d');
    if (!node || !ctx) return;
    const draw = chatHalo(ctx);
    if (reduced) { draw(0,0,0); return; }
    let visible = false, frame = 0, last = 0, elapsed = 0;
    let x=0, y=0, targetX=0, targetY=0;
    const move = (event: PointerEvent) => {
      const rect = node.getBoundingClientRect();
      targetX = (event.clientX-rect.left)/rect.width*2-1;
      targetY = 1-(event.clientY-rect.top)/rect.height*2;
    };
    function reset() { targetX = targetY = 0; }
    const tick = (now: number) => {
      if (now - last >= frameTime) {
        const next = now - (now - last) % frameTime;
        elapsed += next - last;
        last = next;
        x += (targetX-x)*.12;
        y += (targetY-y)*.12;
        draw(elapsed/1000,x,y);
      }
      frame = requestAnimationFrame(tick);
    };
    const sync = () => {
      cancelAnimationFrame(frame);
      if (visible && !document.hidden) {
        last = performance.now();
        draw(elapsed/1000,x,y);
        frame = requestAnimationFrame(tick);
      }
    };
    const detach = observe(node, inView => { visible = inView; sync(); });
    document.addEventListener('visibilitychange', sync);
    node.addEventListener('pointermove',move);
    node.addEventListener('pointerleave',reset);
    return () => {
      detach?.();
      document.removeEventListener('visibilitychange', sync);
      node.removeEventListener('pointermove',move);
      node.removeEventListener('pointerleave',reset);
      cancelAnimationFrame(frame);
    };
  }, [reduced]);

  return <canvas ref={host} className="noteHalo" width={360} height={360} aria-hidden="true"/>;
});

export function NoteChatIntro({travel, children}: {travel?: boolean; children?: React.ReactNode}) {
  return <div className="noteChatIntro">
    <ChatHalo/>
    {children || (travel ? <>
      <strong>这趟旅行，想从哪里开始？</strong>
      <p>说说想去的地方，或选中一段行程和我聊。</p>
    </> : <>
      <strong>想从哪一段聊起？</strong>
      <p>直接提问，或选中一段正文和我讨论。</p>
    </>)}
  </div>;
}
