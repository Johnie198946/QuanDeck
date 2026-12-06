const prefix = '#note-answer?';

export function noteAnswerHref(noteId: string, answerId: string) {
  return prefix + new URLSearchParams({noteId, answerId}).toString();
}

export function readNoteAnswerHref(hash: string) {
  if (!hash.startsWith(prefix)) return;
  const query = new URLSearchParams(hash.slice(prefix.length));
  const noteId = query.get('noteId');
  const answerId = query.get('answerId');
  if (noteId && answerId && noteId.length <= 256 && answerId.length <= 256) return {noteId, answerId};
}
