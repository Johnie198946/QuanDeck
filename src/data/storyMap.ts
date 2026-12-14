export type StoryTheme = 'city' | 'travel' | 'science' | 'construction' | 'growth' | 'frontier' | 'atlas';
export const storyLandmarks = ['market', 'observatory', 'library', 'castle', 'maze', 'beacon', 'lighthouse', 'windmill', 'camp'] as const;
export type StoryLandmark = typeof storyLandmarks[number];

export interface StoryMapPlan {
  theme: StoryTheme;
  worldSeed: string;
  sections: {id:string; title?:string; sourceLine?:number; landmarkTheme:StoryTheme; landmark?:StoryLandmark; summary:string; highlights:string[]}[];
}
export interface SavedStoryMapPlan { version:string; plan:StoryMapPlan }

export interface StoryStop {
  id: string;
  title: string;
  level: 1 | 2;
  parentId: string | null;
  excerpt: string;
  sectionText?: string;
  authoredHeading?: boolean;
  landmarkTheme?: StoryTheme;
  landmark?: StoryLandmark;
}

export interface StoryLine {
  text: string;
  /** Present on real rich-text headings, including the native toolbar's H2 and H3. */
  heading?: number;
  proseOnly?: boolean;
  previousId?: string;
}

const vocabulary: [StoryTheme, RegExp][] = [
  ['city', /产品调研|产品研究|互联网|竞品|商业街|用户痛点|市场分析|用户研究|product research|market research|competitor/gi],
  ['travel', /旅行|旅游|行程|游记|攻略|旅途|景点|itinerary|travel|journey/gi],
  ['science', /技术研究|技术报告|科研|实验|算法|架构|科学|技术|laboratory|technical|experiment|engineering/gi],
  ['construction', /项目实施|实施方案|项目计划|里程碑|建设|交付|施工|implementation|milestone|project plan/gi],
  ['growth', /个人总结|年度总结|年终总结|个人成长|成长|自我回顾|annual review|personal growth/gi],
  ['frontier', /商业战略|战略规划|战略|新大陆|市场拓展|商业计划|strategy|expansion/gi],
];

export function storyTheme(title: string, stops: readonly StoryStop[]): StoryTheme {
  const sections = stops.map(stop => stop.title).join(' ');
  const excerpts = stops.map(stop => stop.excerpt).join(' ').slice(0, 5000);
  let best: StoryTheme = 'atlas';
  let score = 0;
  for (const [theme, words] of vocabulary) {
    const matches = (text: string) => text.match(words)?.length ?? 0;
    const weight = 12 * matches(title) + Math.min(8, 3 * matches(sections)) + Math.min(3, matches(excerpts));
    if (weight > score) {
      best = theme;
      score = weight;
    }
  }
  return best;
}

function headingOf(row: StoryLine) {
  const text = row.text.trim();
  if (row.proseOnly || !text) return;
  if (row.heading) return {rank: row.heading, title: text};
  const typed = /^(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?$/.exec(text);
  if (typed) return {rank: typed[1].length, title: typed[2].trim()};
  // Common hand-written report headings. Avoid treating complete sentences as stops.
  if (text.length > 72 || /[。！？；：:;.!?]$/.test(text)) return;
  if (/^(?:[一二三四五六七八九十百]+[、．]|第[一二三四五六七八九十百\d]+[章节篇])\s*\S/.test(text))
    return {level: 1 as const, title: text};
  if (/^[（(][一二三四五六七八九十百\d]+[）)]\s*\S/.test(text))
    return {level: 2 as const, title: text};
}

function headingKey(parentId: string | null, level: number, title: string) {
  let hash = 2166136261;
  const key = JSON.stringify([parentId, level, title]);
  for (let index = 0; index < key.length; index++)
    hash = Math.imul(hash ^ key.charCodeAt(index), 16777619);
  return 'station-' + (hash >>> 0).toString(36);
}

/** Project the lines already rendered by the writer. Indexes point back to the exact ranges. */
export function storyChapters(rows: StoryLine[], title: string): (StoryStop & {rowIndex: number})[] {
  let fence = '';
  const headings = rows.map(row => {
    const marker = /^(\x60{3,}|~{3,})(.*)$/.exec(row.text.trim());
    if (!row.proseOnly && marker && !row.heading) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = '';
      return null;
    }
    return fence ? null : headingOf(row);
  });
  // A pasted report may repeat its document title as H1 above H2/H3 sections.
  const first = headings.findIndex(Boolean);
  if (first >= 0 && headings[first]?.rank === 1 && headings[first]?.title === title.trim() &&
    headings.filter(heading => heading?.rank === 1).length === 1 &&
    headings.some(heading => heading?.rank === 2)) headings[first] = null;
  const majorRank = headings.reduce((rank,heading)=>Math.min(rank,heading?.rank ?? 7),7);
  const reserved = new Set(rows.flatMap((row, index) => headings[index] && row.previousId ? [row.previousId] : []));
  const used = new Set<string>();
  const occurrences = new Map<string, number>();
  const result: (StoryStop & {rowIndex: number})[] = [];
  let parentId: string | null = null;

  rows.forEach((row, rowIndex) => {
    const heading = headings[rowIndex];
    if (heading === null) return;
    const level = heading?.level ?? (heading?.rank === majorRank ? 1 : heading?.rank && heading.rank > majorRank ? 2 : undefined);
    if (!heading || !level) {
      const last = result.at(-1);
      if (last) {
        last.sectionText = last.sectionText ? last.sectionText + '\n' + row.text.trim() : row.text.trim();
        if (last.excerpt.length < 220) last.excerpt = (last.excerpt + ' ' + row.text.trim()).trim().slice(0, 220);
      }
      return;
    }
    const parent = level === 1 ? null : parentId;
    let id = row.previousId;
    if (!id || used.has(id)) {
      const key = headingKey(parent, level, heading.title);
      let occurrence = occurrences.get(key) ?? 0;
      do {
        occurrence++;
        id = occurrence === 1 ? key : key + '-' + occurrence;
      } while (used.has(id) || reserved.has(id));
      occurrences.set(key, occurrence);
    }
    used.add(id);
    result.push({id, level, title: heading.title, parentId: parent, excerpt: '', rowIndex,
      ...(heading.rank !== undefined && {authoredHeading:true})});
    if (level === 1) parentId = id;
  });
  for (const stop of result) {
    // Local artwork can express a chapter's role even when its overall world
    // is different, e.g. an opportunity represented by an expedition camp.
    if (/产品机会|机会点|新方向|opportunit/i.test(stop.title)) stop.landmarkTheme = 'frontier';
    else if (/结论|终点|总结与展望|conclusion/i.test(stop.title)) stop.landmarkTheme = 'travel';
    else if (/核心洞察|关键发现|insight/i.test(stop.title)) stop.landmarkTheme = 'science';
    else {
      const local = storyTheme(stop.title, [{...stop, title: ''}]);
      if (local !== 'atlas') stop.landmarkTheme = local;
    }
  }
  return result;
}
