import { useState } from 'react';
import { useDocumentTools } from '../../../src/components/knowledge/DocumentTools';
import { documentAppendix } from '../../../src/data/travelStudio';
import { writeStudioAppendix, writeStudioText, canSync } from '../../../src/data/studioStore';
import { useStudio, message } from './context';

type RecordOfChange = { before: string; after: string; linked: boolean; canResume: boolean; revision: number };

export function useDocumentEdits(linked: boolean, undoDraft?: () => void) {
  const { note, studio, busy, notify } = useStudio();
  const [edits, remember] = useState<RecordOfChange[]>([]);
  const [undoing, lock] = useState(false);
  const extra = documentAppendix(studio);
  const body = linked ? extra : note.body;
  const last = edits[edits.length - 1];
  const own = last?.revision === note.revision && last.after === body && last.linked === linked;
  const tools = useDocumentTools({
    body,
    travel: studio.kind === 'travel',
    busy: busy || undoing,
    warn: (text) => notify(text, true),
    hint: linked ? '将保存在手册末尾，调整日程后依然保留。' : undefined,
    write: async (next) => {
      const saved = await (linked ? writeStudioAppendix(note, next) : writeStudioText(note, note.title, next));
      remember([
        ...(own ? edits.slice(-19) : []),
        { before: body, after: next, revision: saved.revision, linked, canResume: canSync(note) },
      ]);
    },
  });
  async function undo() {
    if (!own || busy || undoing) return;
    lock(true);
    try {
      const saved = await (linked
        ? writeStudioAppendix(note, last.before)
        : writeStudioText(note, note.title, last.before, last.canResume));
      remember(edits.slice(0, -1).map((e) => ({ ...e, revision: saved.revision })));
      tools.clear();
    } catch (e) {
      notify(message(e), true);
    } finally {
      lock(false);
    }
  }
  const caption = own ? '撤销正文修改' : '撤销最近一次成稿';
  return { ...tools, body, caption, undo: own ? undo : linked && extra ? undefined : undoDraft };
}
