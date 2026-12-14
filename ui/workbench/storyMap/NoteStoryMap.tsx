import { useEffect, useMemo, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { LoadingDots } from '../../../src/components/ui/LoadingDots';
import { getConfiguredAgents } from '../../../src/integration/configuredAgents';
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
}

export function NoteStoryMap({main,controls,note,title,body,discussionProjectId}:Props) {
  const map = useStoryMap(main,note.id,title,body,true);
  const source = useMemo(() => ({
    noteId:note.id, title:noteDisplayTitle(title,body), body, stops:map.stops, discussionProjectId,
  }), [note.id,title,body,map.stops,discussionProjectId]);
  const [verified, setVerified] = useState<{ source:typeof source; version:string }>();
  const [result, setResult] = useState<{ source:typeof source; plan:StoryMapPlan }>();
  const infer = needsStoryAnalysis(body,map.stops);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const storedVersion = note.storyMapPlan?.version;
  const savedSource = note.body === source.body && note.title === source.title;
  const [retry, setRetry] = useState(0);
  const canGenerate = !!desktopHost()?.expandKnowledge && getConfiguredAgents().some(agent =>
    agent.connectionId && ['codex','claude','dsh'].includes(agent.tool));
  const hasSource = source.stops.length > 0 || infer;

  useEffect(() => {
    setWorking(false);
    setError('');
    if (!hasSource || (!storedVersion && (!canGenerate || !savedSource))) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const version = await storyMapVersion(source.noteId,source.title,source.body,source.stops,source.discussionProjectId);
        controller.signal.throwIfAborted();
        setVerified({source,version});
        if (version === storedVersion || !canGenerate || !savedSource) return;
        setWorking(true);
        const generated = await requestStoryMapPlan({...source,version},controller.signal);
        if (!controller.signal.aborted) setResult({source,plan:generated});
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : '制图未完成。');
      } finally {
        if (!controller.signal.aborted) setWorking(false);
      }
    }, storedVersion && !canGenerate ? 0 : 1000);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [source,storedVersion,canGenerate,savedSource,hasSource,retry]);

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

  const summaryStatus = working ? 'Agent 正在总结章节…'
    : error ? '摘要暂不可用，请重试。'
    : storedVersion && verified?.source !== source ? '正在读取章节摘要…'
    : canGenerate ? '正在准备章节摘要…' : '请在桌面版连接 Agent 以生成章节摘要。';

  return <>
    <StoryMap {...map} noteId={note.id} title={title} theme={world?.theme ?? map.theme}
      stops={stops} worldSeed={world?.worldSeed} sectionInsights={insights} summaryStatus={summaryStatus}
      onNavigate={id => map.onNavigate(id,insights[id]?.sourceLine)}/>
    {controls && (working || error) && createPortal(<>
      {working && <span className="qr-story-loading" role="status" aria-label="正在生成叙事地图"><LoadingDots/></span>}
      {error && <p className="qr-story-error" role="alert">{error}
        {canGenerate && <button type="button" className="qd-link" onClick={() => setRetry(count => count+1)}>重试</button>}
      </p>}
    </>,controls)}
  </>;
}
