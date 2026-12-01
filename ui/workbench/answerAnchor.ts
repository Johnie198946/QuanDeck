import { locateSelection, type NoteExpansion, type NoteSelection } from '../../src/data/knowledgeNotes';

import { hashText } from '../../src/data/contentHash';

interface Context {
  before: string;
  after: string;
}
interface DuplicateEvidence { previewDuplicateAnchor?: Context[]; previewExactBodyHash?: string }
type AnchoredAnswer = NoteExpansion & DuplicateEvidence;

function uniqueOffset(body: string, quote: string, { before, after }: Context) {
  const key = before + quote + after;
  const first = body.indexOf(key);
  if (first >= 0 && body.indexOf(key, first + 1) < 0) return first + before.length;
}

export function capturePreviewAnchor(body: string, selection: NoteSelection, parent?: NoteExpansion): DuplicateEvidence {
  // A follow-up still refers to its parent's original passage, even when an
  // intervening edit has left only a different occurrence of the same words.
  const inherited = parent as AnchoredAnswer | undefined;
  if (inherited?.previewDuplicateAnchor) return {
    previewDuplicateAnchor: inherited.previewDuplicateAnchor,
    ...(inherited.previewExactBodyHash && { previewExactBodyHash: inherited.previewExactBodyHash }),
  };
  const { quote, offset } = selection;
  const first = body.indexOf(quote);
  if (!quote || first < 0 || body.indexOf(quote, first + 1) < 0) return {};
  const at = body.slice(offset, offset + quote.length) === quote ? offset : locateSelection(body, selection);
  const evidence: Context[] = [];
  if (at !== undefined) {
    const before = body.slice(Math.max(0, at - 112), at);
    const after = body.slice(at + quote.length, at + quote.length + 112);
    const lineBefore = before.slice(before.lastIndexOf('\n') + 1);
    const lineAfter = after.split('\n', 1)[0];
    // Store each independent cue only when it distinguished this occurrence at
    // capture time. An empty boundary or punctuation alone is not an identity.
    const candidates = [
      { before: lineBefore, after: lineAfter }, { before: lineBefore, after: '' }, { before: '', after: lineAfter },
      { before, after }, { before, after: '' }, { before: '', after },
    ];
    for (const cue of candidates) {
      if (!/[\p{L}\p{N}]/u.test(cue.before + cue.after) || uniqueOffset(body, quote, cue) !== at) continue;
      if (!evidence.some(other => other.before === cue.before && other.after === cue.after)) evidence.push(cue);
    }
  }
  return {
    previewDuplicateAnchor: evidence,
    // Even identical paragraphs can be placed precisely in the unchanged
    // source. Persist just its product hash instead of duplicating the note.
    ...(at !== undefined && !evidence.length && { previewExactBodyHash: hashText(body) }),
  };
}

export function previewAnswerSelection(body: string, item: NoteExpansion): NoteSelection | undefined {
  const cues = (item as AnchoredAnswer).previewDuplicateAnchor;
  const original = item.selection;
  if (!cues) return locateSelection(body, original) !== undefined ? original : undefined;
  if (!cues.length) {
    if ((item as AnchoredAnswer).previewExactBodyHash !== hashText(body)) return;
    const { quote, offset } = original;
    if (body.slice(offset, offset + quote.length) !== quote) return;
    return { quote, offset, before: body.slice(0, offset), after: body.slice(offset + quote.length) };
  }
  let resolved: NoteSelection | undefined;
  for (const cue of cues) {
    const offset = uniqueOffset(body, original.quote, cue);
    if (offset === undefined) continue;
    if (resolved && resolved.offset !== offset) return;
    // This exact, currently unique context also gives the product's DOM range
    // resolver the same candidate, irrespective of older surrounding offsets.
    resolved = { quote: original.quote, offset, ...cue };
  }
  return resolved;
}
