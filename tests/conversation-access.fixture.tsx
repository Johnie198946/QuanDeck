import {createRef, useRef, useState} from 'react';
import {flushSync} from 'react-dom';
import {createRoot} from 'react-dom/client';
import {ConversationAccess, useConversationEntry, useOpenConversation} from '../src/components/chat/ConversationAccess';

// Reconnect the layout effect just after the first frame without replacing the
// underlying field. A second frame owned by the old registration would be lost.
function Composer() {
  const field = createRef<HTMLTextAreaElement>();
  useConversationEntry('start',field);
  return <textarea ref={field} aria-label="切页练习"/>;
}

function Trigger() {
  const open = useOpenConversation();
  return <button type="button" onClick={open}>聚焦练习</button>;
}

function Example({revision}:{revision:number}) {
  const [shown,show] = useState(false);
  const navigation = useRef(0);
  return <ConversationAccess navigation={navigation} temporary={() => {}} start={() => { show(true); return 'start'; }}>
    <Trigger/>
    {shown && <div data-revision={revision}><Composer/></div>}
  </ConversationAccess>;
}

export async function checkRegistration() {
  const host = document.createElement('section');
  document.body.prepend(host);
  const root = createRoot(host);
  const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
  try {
    flushSync(() => root.render(<Example revision={1}/>));
    flushSync(() => host.querySelector('button')!.click());
    const field = host.querySelector('textarea');
    await frame();
    flushSync(() => root.render(<Example revision={2}/>));
    await frame();
    return !!field && field === host.querySelector('textarea') && document.activeElement === field;
  } finally {
    root.unmount();
    host.remove();
  }
}
