import { readDetail, type WorkDetail } from './workNote';
import { designText, readCardDesign, readCardMedia, remapChecks, type CardDesign, type CardMedia } from './agentCard';
import { inferTemplate, projectSentence, type Projection } from './sentenceProjection';
import { isChecklist, isTemplate, templates, type TemplateId } from './sentenceTemplates';

export const sentenceLimit = 2400;
export type SentenceFields = { work?:WorkDetail; template: TemplateId; text: string; checks: string; design?: CardDesign; media?: CardMedia };
export type SentenceBlock = { id: string; kind: 'sentence'; fields: SentenceFields; steps: [] };

export function sentenceFields(source: string, manual?: TemplateId, previous?: SentenceFields): SentenceFields {
  const text = source.trim(),
    template = manual ?? inferTemplate(text);
  let checks = '';
  if (isChecklist(template)) {
    // Match checked rows by text and occurrence, not position. Reordering or
    // inserting a row must never mark another task as completed.
    const saved = new Map<string, string[]>();
    if (previous && !previous.design && isChecklist(previous.template)) {
      projectSentence(previous.text, previous.template).steps.forEach((step, i) => {
        if (!step.value) return;
        const rows = saved.get(step.value) ?? [];
        rows.push(previous.checks[i] ?? step.checked ?? '0');
        saved.set(step.value, rows);
      });
    }
    checks = projectSentence(text, template)
      .steps.map((step) => saved.get(step.value ?? '')?.shift() ?? step.checked ?? '0')
      .join('');
  }
  return { template, text, checks,...(previous?.text===text && previous.template===template && !previous.design && previous.media? {media:previous.media}:{}) };
}
export function composedFields(text:string,design:CardDesign,media?:CardMedia,previous?:SentenceFields):SentenceFields {
  return {text:text.trim(),template:inferTemplate(text),design,checks:remapChecks(design,previous?.design,previous?.checks),...(media?{media}:{})};
}

export function sentenceBlock(fields: SentenceFields, id: string = crypto.randomUUID()): SentenceBlock {
  return { id, kind: 'sentence', fields, steps: [] };
}
export function readSentence(raw: string): SentenceBlock | undefined {
  if (raw.length > 50000 || !raw.includes('"sentence"')) return;
  try {
    const value = JSON.parse(raw);
    const f = value?.fields;
    if (
      value?.kind === 'sentence' &&
      typeof value.id === 'string' &&
      value.id &&
      value.id.length <= 128 &&
      isTemplate(f?.template) &&
      typeof f.text === 'string' &&
      !!f.text.trim() &&
      f.text.length <= sentenceLimit &&
      typeof f.checks === 'string' &&
      /^[01]*$/.test(f.checks) &&
      f.checks.length <= sentenceLimit &&
      Array.isArray(value.steps) &&
      value.steps.length === 0
    )
    {
      const design=readCardDesign(f.design,!!readDetail(f.work)),media=readCardMedia(f.media);
      if(f.design!==undefined && !design)return;
      return sentenceBlock({ ...f.work&&{work:readDetail(f.work)}, template: f.template, text: f.text, checks: f.checks,...design&&{design},...media&&{media} }, value.id);
    }
  } catch {
    /* Invalid and future formats stay visible as regular fenced code. */
  }
}
export function flipCheck(f: SentenceFields, index: number): SentenceFields {
  const bits = f.checks.split('');
  if (index >= 0 && index < bits.length) bits[index] = bits[index] === '1' ? '0' : '1';
  return { ...f, checks: bits.join('') };
}

export function fencedBlock(raw: string) {
  const fence = String.fromCharCode(96).repeat(3);
  return fence + 'quandeck\n' + raw.split(String.fromCharCode(96)).join('\\u0060') + '\n' + fence;
}
export const cardMarkdown = (card: SentenceBlock) => fencedBlock(JSON.stringify(card));
export function assertCardSize(fields:SentenceFields) {
 const encoded=cardMarkdown(sentenceBlock(fields,'a'.repeat(128)));
 if(encoded.length>50000 || !readSentence(encoded.split('\n')[1]))throw Error('卡片内容过长或格式不完整，请精简后再试。');
}

export function compareValues({ id, fields: f }: Projection) {
  if (id !== 'measure' || !f.old || !f.value || !f.unit) return;
  const from = Number(f.old),
    to = Number(f.value);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return;
  const change = to - from;
  const unit = f.unit === '%' ? ' 个百分点' : ' ' + f.unit;
  const amount = Number(Math.abs(change).toFixed(4));
  const delta = change === 0 ? '持平' : (change > 0 ? '增加 ' : '减少 ') + (amount || Math.abs(change)) + unit;
  const rate = from > 0 && change !== 0 && f.unit !== '%' ? Math.abs((change / from) * 100) : undefined;
  return { from, to, delta, rate: rate !== undefined && Number.isFinite(rate) ? Number(rate.toFixed(1)) + '%' : '' };
}
export function cardSums({ id, steps }: Projection) {
  const sums = new Map<string, number>();
  if (id === 'cost')
    for (const { unit, value } of steps) {
      if (unit && value) sums.set(unit, (sums.get(unit) ?? 0) + Math.round(Number(value) * 100));
    }
  return Array.from(sums)
    .filter(([, n]) => Number.isSafeInteger(n))
    .map(([unit, total]) => unit + ' ' + (total / 100).toLocaleString('zh-CN'));
}
export function progressOf({ steps, fields, id }: Projection) {
  if (id !== 'accept' || !steps.length || new Set(steps.map((s) => s.unit)).size !== 1) return;
  const sum = steps.reduce((n, s) => n + Number(s.value), 0);
  const total = Number(fields.total || sum);
  if (!Number.isSafeInteger(total) || total <= 0 || sum > total) return;
  return { total, unit: steps[0].unit };
}
export function readableCard(f: SentenceFields) {
  const sources=f.media?.pictures.map(p=>[p.subject,p.credit,p.license,p.lic,p.page].filter(Boolean).join(' · '))??[];
  if(f.design) return [designText(f.design,f.checks),...sources].join('\n');
  const projected = projectSentence(f.text, f.template);
  if (isChecklist(f.template) && projected.steps.length)
    return projected.steps.map((s, i) => '- [' + (f.checks[i] === '1' ? 'x' : ' ') + '] ' + s.value).join('\n');
  const comparison = compareValues(projected);
  const extra = comparison
    ? [comparison.delta, comparison.rate].filter(Boolean).join(' · ')
    : cardSums(projected).join(' · ');
  return [f.text, extra,...sources].filter(Boolean).join('\n');
}
export function cardLabel(card: SentenceBlock) {
  return card.fields.design?.label || card.fields.design?.title || templates[card.fields.template].name;
}
