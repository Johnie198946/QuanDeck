import type { outcomeShelf } from '../../src/components/homepage/outcomeShelf';

export type OutcomeRow = ReturnType<typeof outcomeShelf>[number];
type DocumentFields = Pick<OutcomeRow,'entry'|'resultText'|'outcome'|'delivered'>;

/** A standalone first line can name the document while the remaining paragraphs are its body. */
export function outcomeDocument({entry,resultText,outcome,delivered}: DocumentFields) {
  const text = resultText?.trim() ?? '';
  const [first = '',...rest] = text.split(/\r?\n/);
  const heading = first.trim().replace(/^#{1,6}\s+/, '');
  const body = rest.join('\n').trim();
  if (body && heading.length > 0 && heading.length <= 64 && !/[。！？!?；;.：:]$/.test(heading) && !/^([-*+]\s|\d+[.)]\s)/.test(heading)) {
    return {title:heading,body};
  }
  const title = outcome?.files?.find(file=>file.name.trim())?.name || delivered.find(item=>item.title?.trim())?.title || entry.title;
  return {title,body:text === title ? '' : text};
}
