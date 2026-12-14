import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../../src/components/ui/Icon';
import { noteDisplayTitle, type KnowledgeNote } from '../../../src/data/knowledgeNotes';
import { cachedStoryMapPlan, needsStoryAnalysis, requestStoryMapPlan, savedStoryMapWorld, storyMapVersion, type StoryMapPlan } from '../../../src/data/storyMapPlan';
import { desktopHost } from '../../../src/integration/desktop';
import StoryMap from './StoryMap';
import { useStoryMap } from './useStoryMap';

interface Props {
  main: RefObject<HTMLDivElement|null>;
  controls: HTMLDivElement|null;
  note: KnowledgeNote;
  title: string;
  body: string;
  discussionProjectId?: string;
  saveDraft: () => Promise<unknown>;
}

export function NoteStoryMap({main,controls,note,title,body,discussionProjectId,saveDraft}:Props) {
  const map = useStoryMap(main,note.id,title,body,true);
  const source = useMemo(() => ({
    noteId:note.id, title:noteDisplayTitle(title,body), body, stops:map.stops, discussionProjectId,
  }), [note.id,title,body,map.stops,discussionProjectId]);
  const [verified, setVerified] = useState<{ source:typeof source; version:string }>();
  const [result, setResult] = useState<{ source:typeof source; plan:StoryMapPlan }>();
  const infer = needsStoryAnalysis(body,map.stops);
  const canGenerate = !!desktopHost()?.expandKnowledge && (source.stops.length > 0 || infer);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef<AbortController | null>(null);

  useLayoutEffect(() => {
    setWorking(false);
    setError('');
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, [source]);

  useEffect(() => {
    if (!note.storyMapPlan) return;
    let live = true;
    void storyMapVersion(source.noteId,source.title,source.body,source.stops,source.discussionProjectId)
      .then(version => { if (live) setVerified({source,version}); })
      .catch(() => { if (live) setError('暂时无法核对当前版本的地图。'); });
    return () => { live=false; };
  }, [source,note.storyMapPlan?.version]);

  const plan = useMemo(() => {
    if (result?.source===source) return result.plan;
    if (verified?.source===source) return cachedStoryMapPlan(note.storyMapPlan,verified.version,source.stops);
  }, [source,verified,result,note.storyMapPlan]);
  // Edits expire the summaries, while the note keeps its landscape between revisions.
  const world = plan ?? savedStoryMapWorld(note.storyMapPlan);
  const insights = useMemo(() => Object.fromEntries((plan?.sections ?? []).map(s => [s.id,s])), [plan]);
  const stops = useMemo(() => {
    if (plan && infer) return plan.sections.flatMap(section=>section.title ? [{
      ...section,title:section.title,level:1 as const,parentId:null,excerpt:'',
    }] : []);
    return source.stops.map(stop => insights[stop.id]
      ? {...stop,landmarkTheme:insights[stop.id].landmarkTheme,landmark:insights[stop.id].landmark} : stop);
  }, [source.stops,insights,plan,infer]);

  const generate = useCallback(async () => {
    if (pending.current || !canGenerate) return;
    const controller = new AbortController();
    pending.current = controller;
    setError('');
    setWorking(true);
    try {
      await saveDraft();
      controller.signal.throwIfAborted();
      const version = await storyMapVersion(source.noteId,source.title,source.body,source.stops,source.discussionProjectId);
      controller.signal.throwIfAborted();
      const generated = await requestStoryMapPlan({...source,version},controller.signal);
      if (!controller.signal.aborted) setResult({source,plan:generated});
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : '摘要生成未完成，请重试。');
    } finally {
      if (pending.current===controller) {
        pending.current = null;
        setWorking(false);
      }
    }
  }, [saveDraft, source, canGenerate]);

  const checking = !!note.storyMapPlan && verified?.source !== source && !error;
  const onPreview = !infer && canGenerate && !checking && !working && !error && !plan ? generate : undefined;
  const summaryStatus = working ? 'Agent 正在总结章节…'
    : checking ? '正在读取章节摘要…'
    : error ? '摘要暂不可用，请在地图上方重试。'
    : canGenerate ? '正在准备章节摘要…' : '请在桌面版连接 Agent 以生成章节摘要。';

  return <>
    <StoryMap {...map} noteId={note.id} title={title} theme={world?.theme ?? map.theme}
      stops={stops} worldSeed={world?.worldSeed} sectionInsights={insights}
      summaryStatus={summaryStatus} onPreview={onPreview}
      onNavigate={id=>map.onNavigate(id,insights[id]?.sourceLine)}/>
    {controls && canGenerate && !plan && createPortal(<>
      <button type="button" className="qr-story-generate" disabled={working || checking} onClick={() => void generate()}
        title={infer ? '请默认 Agent 分析笔记并生成叙事地图' : '请默认 Agent 总结各章节并生成地图导览'}><Icon name="ask-ai" size={15}/>
        {infer
          ? working ? '正在分析笔记…' : error ? '重试制图' : note.storyMapPlan ? '更新地图' : '生成地图'
          : working ? '正在生成摘要…' : error ? '重试摘要' : note.storyMapPlan ? '更新摘要' : '生成摘要'}</button>
      {error && <p className="qr-story-error" role="alert">{error}</p>}
    </>,controls)}
  </>;
}
