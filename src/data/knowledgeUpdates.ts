import { emptyKnowledge, type KnowledgeLibrary } from './knowledgeNotes';

type View = { library: KnowledgeLibrary; ready: boolean; error: string };
type Listener = (view: View) => void;

export function initialKnowledgeView(): View {
  return { library: emptyKnowledge(), ready: false, error: '' };
}

/** Share one read-only view per renderer. Commands still read the current
 * serialized value independently before comparing and writing a revision. */
export function createKnowledgeSubscription(
  read: () => Promise<KnowledgeLibrary>,
  watch: (changed: () => void) => () => void,
) {
  const listeners = new Set<Listener>();
  let current: View | undefined;
  let unsubscribe: (() => void) | undefined;
  let retry: (() => void) | undefined;

  function connect() {
    let active = true, pending = false, dirty = false;
    async function drain() {
      while (active && dirty) {
        dirty = false;
        let next: View;
        try {
          next = { library: await read(), ready: true, error: '' };
        } catch (error) {
          next = { library: emptyKnowledge(), ready: true,
            error: error instanceof Error ? error.message : '暂时无法加载资料' };
        }
        // A second window may have committed while IPC was in flight.
        if (!active || dirty) continue;
        current = next;
        for (const notify of listeners) notify(next);
      }
      pending = false;
    }
    function refresh() {
      if (!active) return;
      current = undefined;
      dirty = true;
      if (pending) return;
      pending = true;
      queueMicrotask(() => void drain());
    }
    retry = refresh;
    const off = watch(refresh);
    refresh();
    return () => { active = false; off(); };
  }

  return (notify: Listener) => {
    listeners.add(notify);
    if (!unsubscribe) unsubscribe = connect();
    if (current?.error) retry?.();
    else if (current) notify(current);
    return () => {
      listeners.delete(notify);
      if (listeners.size) return;
      unsubscribe?.();
      unsubscribe = undefined;
      retry = undefined;
      current = undefined;
    };
  };
}
