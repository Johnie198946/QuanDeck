/// <reference lib="es2022.intl" />
// Adapted from Rare UI (https://rareui.com) for QuanDeck.
// Copyright (c) 2026 Swami Malode. See RARE-UI-LICENSE.txt.
const segmenter = new Intl.Segmenter('zh', { granularity: 'word' });
const wordsPerSecond = 8;
const maxChunk = 3;
const catchUp = 16;

export function replyWordEnds(text: string) {
  const ends: number[] = [];
  for (const token of segmenter.segment(text)) {
    const end = token.index + token.segment.length;
    if (token.isWordLike || /\p{Extended_Pictographic}/u.test(token.segment)) ends.push(end);
    else if (ends.length) ends[ends.length - 1] = end;
  }
  if (text && !ends.length) ends.push(text.length);
  return ends;
}

export function nextReplyChunk(text: string, ends: number[], from: number, random = Math.random) {
  let lo = 0, hi = ends.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (ends[mid] <= from) lo = mid + 1;
    else hi = mid;
  }
  const backlog = ends.length - lo;
  const chunk = Math.min(backlog, 1 + Math.floor(random() * maxChunk) + Math.floor(backlog / catchUp));
  const end = ends[lo + chunk - 1] ?? text.length;
  const landed = text.slice(from, end).trimEnd();
  const pause = /[。！？.!?][”’」』）)]*$/u.test(landed) ? 240 : /[，、；：,;:]$/u.test(landed) ? 90 : 0;
  const delay = (chunk * (1000 / wordsPerSecond) * (.5 + random()) + pause) / (1 + backlog / catchUp);
  return { end, delay };
}

// This clock is used only after a complete, non-streaming reply has arrived.
// Preserve the cadence of short answers, but catch up on word boundaries when
// the model has already finished a long document or the window was obscured.
export const revealBudgetMs = 2400;
export function boundedReplyChunk(text: string, ends: number[], from: number, elapsedMs: number) {
  const left = Math.max(0, revealBudgetMs - elapsedMs);
  if (!left || !ends.length) return {end:text.length, delay:0};
  const next = nextReplyChunk(text, ends, from);
  const delay = Math.min(left, 180, next.delay);
  const index = Math.floor(ends.length * (elapsedMs + delay) / revealBudgetMs) - 1;
  const catchUp = delay >= left ? text.length : ends[index] ?? 0;
  return {end: Math.max(next.end, catchUp), delay};
}

// Close an unfinished inline style for this frame only. Stored and copied Markdown stays verbatim.
export function streamingMarkdownPreview(source: string) {
  let fence = '';
  let inlineStart = 0;
  for (const match of source.matchAll(/^ {0,3}(`{3,}|~{3,}).*$|^\s*$/gm)) {
    const marker = match[1];
    if (marker && !fence) fence = marker;
    else if (marker && marker[0] === fence[0] && marker.length >= fence.length &&
        match[0].trim() === marker) fence = '';
    inlineStart = match.index! + match[0].length;
  }
  if (fence) return source;
  const before = source.slice(0,inlineStart), line = source.slice(inlineStart);
  const pendingLink = /!?\[([^\]\n]*)\](?:\([^()\n]*)?$/u.exec(line) ?? /!?\[([^\]\n]*)$/u.exec(line);
  const body = pendingLink ? line.slice(0,pendingLink.index) + pendingLink[1] : line;
  const open: string[] = [];
  let code = '';
  for (const match of body.matchAll(/\\.|(`+|\*\*\*|___|\*\*|__|~~|\*|_)/gu)) {
    const token = match[1];
    if (!token) continue;
    if (token[0] === '`') {
      if (!code || code === token) code = code ? '' : token;
      continue;
    }
    if (code) continue;
    const left = body[match.index! - 1] ?? '', right = body[match.index! + token.length] ?? '';
    if (token[0] === '_' && /\w/.test(left) && /\w/.test(right)) continue;
    if (open[open.length-1] === token && /\S/u.test(left)) open.pop();
    else if (/\S/u.test(right)) open.push(token);
  }
  return before + body + code + open.reverse().join('');
}
