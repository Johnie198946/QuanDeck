import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import departure from '../../assets/agent-welcome/departure.webp';
import notebook from '../../assets/agent-welcome/notebook.webp';
import observatory from '../../assets/agent-welcome/observatory.webp';
import { AGENT_GUIDES } from '../../integration/agentGuides';
import { CONFIGURED_AGENTS_KEY, isEmptyAgentSetting, useConfiguredAgents, type ConfiguredAgent } from '../../integration/configuredAgents';
import { TOOL_LABELS, testsModelReply, type ToolId } from '../../integration/contracts';
import { localValues } from '../../integration/protectedStorage';
import { readPreferences, saveReviewedPreferences } from '../../state/preferences';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { desktopHost } from '../../integration/desktop';
import { QuanDeckMark } from '../brand/QuanDeckLogo';
import { AgentSetupGuide } from '../deck/AgentSetupGuide';
import { useReducedEffects } from '../ui/useReducedEffects';
import { AgentConnectionSetup, type QuickConnection } from '../deck/AgentConnectionSetup';
import { AgentLogo } from '../ui/AgentLogo';
import { Icon } from '../ui/Icon';
import { useLaunchComplete } from '../ui/LaunchBoundary';
import { DialogCloseButton, ModalDialog } from '../ui/ModalDialog';
import { useSurfaceChange } from '../ui/surfaceMotion';
import './agent-welcome.css';

const story = [
  { stage: 'intro', art: departure, title: '连接你的第一个 Agent' },
  { stage: 'choose', art: observatory, title: '选择一个 AI 工具' },
  { stage: 'examples', art: notebook, title: '从一句话开始' },
] as const;
const examples = [
  { name: '规划旅行', text: '周末想去湖边住一晚，从杭州出发，帮我安排一条轻松的两日路线。' },
  { name: '整理思路', text: '我想开始写周记。先问我三个问题，帮我梳理这一周最值得记下的事。' },
  { name: '拆解任务', text: '下周五要做一次产品演示，帮我倒推准备计划，列出每天要做的事。' },
];
type Stage = typeof story[number]['stage'] | 'verify' | 'help' | 'saved';
type HomeDraft = RefObject<((text: string) => boolean) | null>;

// Decide once, after the actual launch artwork has left the screen. A window
// opened behind another one must not take focus or interrupt an ongoing action.
export function AgentWelcomeOnLaunch({homeDraft, atHome}: {homeDraft: HomeDraft; atHome: boolean}) {
  const ready = useLaunchComplete();
  const [state, setState] = useState<'waiting' | 'open' | 'done'>('waiting');
  const { toast } = useWorkdeck();
  useLayoutEffect(() => {
    // Tray actions and native deep links can change the active destination
    // even while a modal is open. Give it up without recording a user skip.
    if (!atHome) {
      setState('done');
      return;
    }
    if (!ready || state !== 'waiting') return;
    function considerOpening() {
      if (document.hidden || !document.hasFocus()) return;
      const available = document.querySelector('.qd-product-home')?.getClientRects().length &&
        !document.querySelector('dialog[open], [aria-modal="true"]') &&
        !document.activeElement?.matches('input, textarea, [contenteditable=true]');
      try {
        setState(available && !readPreferences().agentWelcomeDismissed &&
          isEmptyAgentSetting(localValues.getItem(CONFIGURED_AGENTS_KEY)) ? 'open' : 'done');
      } catch { setState('done'); }
    }
    considerOpening();
    document.addEventListener('visibilitychange', considerOpening);
    window.addEventListener('focus', considerOpening);
    return () => {
      document.removeEventListener('visibilitychange', considerOpening);
      window.removeEventListener('focus', considerOpening);
    };
  }, [ready, state, atHome]);

  if (!atHome || state !== 'open') return null;
  return <AgentWelcome homeDraft={homeDraft} onClose={dismissed => {
    setState('done');
    if (!dismissed) return;
    const { agentWelcomeDismissed } = readPreferences();
    if (!agentWelcomeDismissed) {
      void saveReviewedPreferences({ agentWelcomeDismissed: true }, { agentWelcomeDismissed })
        .catch(() => toast('未能保存引导偏好，下次打开时可能会再次提示。', 'error'));
    }
  }}/>;
}

function ConnectionFlight({ model }: { model: QuickConnection }) {
  const { guide, pending, workBuddyStage, verified, diagnosis, error } = model;
  const state = diagnosis || error ? 'failed' : verified ? 'verified' :
    pending === 'test' || workBuddyStage ? 'testing' : 'idle';
  return <div className="qaw-flight" data-phase={state} aria-hidden="true">
    <span className="qaw-terminal"><AgentLogo agent={{ ...guide, color: 'var(--qr-copy)' }} tool={guide.id} size={32}/></span>
    <span className="qaw-path">
      <span className="qaw-plane"><Icon name={state === 'verified' ? 'check' : state === 'failed' ? 'alert' : 'plane'} size={18}/></span>
    </span>
    <span className="qaw-terminal"><QuanDeckMark size={26}/></span>
  </div>;
}

function verificationText(model: QuickConnection) {
  const { guide, pending, testStage, oneClick, workBuddyStage, hostIssue, diagnosis, error, tools, verified, dispatchable } = model;
  if (pending === 'save') return ['正在保存配置…', '正在将连接保存到这台电脑。'];
  if (error) return [verified ? '配置还没保存' : '连接未完成', error];
  if (workBuddyStage) return ['正在连接 WorkBuddy', {
    installing:'正在准备 WorkBuddy…', checking:'正在验证连接…',
    authorizing:'正在打开腾讯授权页…', waiting:'请在授权页扫码，完成后会自动连接。',
  }[workBuddyStage]];
  if (pending === 'test') return ['正在测试 ' + guide.name, testStage === 'reply' ? '已找到工具，正在等待模型回复…' : '正在检查工具和登录状态…'];
  if (pending) return ['正在检测本机工具…', '检查完成后可以继续。'];
  if (hostIssue && !oneClick) return ['本机服务还没准备好', '请重新检测，或稍后从「Agent 管理」继续。'];
  if (diagnosis) return [diagnosis.title, diagnosis.next];
  if (verified) return ['测试通过', dispatchable ? '保存后，所有项目都可以使用 ' + guide.name + '。' : '此连接只支持打开讨论，不能自动派发任务。'];
  if (oneClick) return ['连接 WorkBuddy', '首次连接需在腾讯授权页扫码，验证通过后自动保存。'];
  const selected = tools.find(item => item.tool === guide.id);
  if (selected?.installed === false) return ['尚未检测到 ' + guide.name, '可以先看安装与登录步骤，或在高级配置中手动选择程序。'];
  if (selected?.login === 'signed_out') return [guide.name + ' 需要登录', '请先在工具中完成登录，再回来测试连接。'];
  return ['连接 ' + guide.name, testsModelReply(guide.id)
    ? '测试会向模型发一条短消息，可能消耗额度。测试在空白目录中进行。'
    : '在空白目录中验证连接，不会读取你的项目文件。测试通过后再保存。'];
}

interface WelcomeProps {
  homeDraft?: HomeDraft;
  onClose: (dismissed: boolean) => void;
}

export function AgentWelcome({ onClose, homeDraft }: WelcomeProps) {
  const { configured } = useConfiguredAgents([]);
  const { toast } = useWorkdeck();
  const [stage, setStage] = useState<Stage>('intro');
  const [advanced, setAdvanced] = useState<{tool?: ToolId}>();
  const [profile, setProfile] = useState<ConfiguredAgent>();
  const [example, setExample] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const detail = useId();
  const content = useSurfaceChange<HTMLDivElement>(stage, 'step');
  const quote = useSurfaceChange<HTMLQuoteElement>(example, 'step');
  const reduced = useReducedEffects();
  const index = stage === 'saved' ? 2 : stage === 'verify' || stage === 'help' ? 1 :
    story.findIndex(item => item.stage === stage);
  const closing = useRef(false);
  const exit = (dismissed: boolean, draft?: string) => {
    if (closing.current) return;
    closing.current = true;
    const finish = () => {
      onClose(dismissed);
      if (draft && !homeDraft?.current?.(draft)) toast('已保留原来的内容，示例没有填入。');
    };
    const node = dialog.current;
    if (!node || !node.animate || reduced || document.hidden) return finish();
    setLeaving(true);
    const out = node.animate([{opacity:1}, {opacity:0, transform:'translateY(9px) scale(.975)'}],
      {duration:170, easing:'ease-in', fill:'forwards'});
    void out.finished.then(finish, finish);
  };
  const saved = (agent: ConfiguredAgent) => {
    setProfile(agent);
    setAdvanced(undefined);
    setStage('saved');
  };
  useEffect(() => {
    // If another window filled the empty preference while browsing, get out
    // of its way. The form owns its own acknowledgement during a save.
    if (configured.length && !profile && !advanced && stage !== 'verify') onClose(false);
  }, [configured.length, profile, advanced, stage, onClose]);
  useLayoutEffect(() => {
    const node = dialog.current;
    if (!node) return;
    node.scrollTop = 0;
    // Keep keyboard users on the pager for repeated turns. The same footer
    // position can otherwise change from “Connect” to “Advanced settings”.
    if (!node.querySelector('.qaw-pager')?.contains(document.activeElement)) {
      node.querySelector('h2')?.focus({preventScroll:true});
    }
  }, [stage, advanced]);

  if (advanced) return <AgentConnectionSetup key="advanced" initialTool={advanced.tool}
    onFirstConnection={saved} onClose={() => setAdvanced(undefined)}/>;

  const browse = stage === 'intro' || stage === 'choose' || stage === 'examples';
  const navigate = (next: number) => setStage(story[(next + story.length) % story.length].stage);
  const dismiss = () => exit(stage !== 'saved');
  const sample = examples[example];
  const canUseSample = !profile || !!profile.capabilities?.dispatch;
  const completeName = profile && (profile.displayName || TOOL_LABELS[profile.tool]);
  const sampleChooser = <>
    <div className="qaw-examples" role="group" aria-label="选一句试试">
      {examples.map(({name}, i) => <button key={name} type="button" aria-pressed={i === example}
        onClick={() => setExample(i)}>{name}</button>)}
    </div>
    <blockquote ref={quote} aria-live="polite">{sample.text}</blockquote>
  </>;

  function render(model: QuickConnection) {
    const { pending, tools, guide, workBuddyStage, oneClick, hostIssue, diagnosis, verified } = model;
    const saving = pending === 'save';
    const busy = !!pending || !!workBuddyStage;
    const retry = !oneClick && (hostIssue || diagnosis?.stage === 'host');
    const [status, note] = verificationText(model);
    const choose = (tool: ToolId) => {
      if (!desktopHost()) return setAdvanced({tool});
      model.select(tool);
      const missing = tools.find(entry => entry.tool === tool)?.installed === false;
      setStage(missing && !(tool === 'workbuddy' && desktopHost()?.connectWorkBuddy) ? 'help' : 'verify');
    };
    const back = () => {
      if (stage === 'help') setStage('verify');
      else { model.select('codex'); setStage('choose'); }
    };
    const primary = stage === 'intro' || stage === 'examples'
      ? <button type="button" className="qd-btn primary qaw-connect" onClick={() => setStage('choose')}>
          连接 Agent<Icon name="plane" size={17}/>
        </button>
      : stage === 'choose'
      ? <button type="button" className="qaw-link" onClick={() => setAdvanced({})}>
          高级配置<Icon name="diagonal-arrow" size={15}/>
        </button>
      : stage === 'help'
      ? <button type="button" className="qd-btn primary qaw-connect" disabled={busy}
          onClick={() => { if (!oneClick) model.retry(); setStage('verify'); }}>
          {oneClick ? '返回连接' : '已准备好，重新检测'}<Icon name="arrow-right" size={16}/>
        </button>
      : stage === 'verify'
      ? <button type="button" className="qd-btn primary qaw-connect" disabled={busy || (!retry && !verified && !oneClick && !model.canTest)}
          onClick={retry ? model.retry : verified ? model.save : model.test}>
          {saving ? '正在保存…' : busy ? '连接中…' : retry ? '重新检测' : verified ? '保存配置' :
            oneClick ? '连接 WorkBuddy' : diagnosis ? '重新测试' : '测试连接'}
          {!busy && <Icon name={verified ? 'check' : 'arrow-right'} size={17}/>}
        </button>
      : <button type="button" className="qd-btn primary qaw-connect"
          onClick={() => exit(false, homeDraft && canUseSample ? sample.text : undefined)}>
          {homeDraft && canUseSample ? '填入首页' : homeDraft ? '进入工作台' : '完成'}<Icon name="arrow-right" size={17}/>
        </button>;

    return createPortal(
      <ModalDialog className={'qd-agent-welcome qaw-' + stage + (leaving ? ' qaw-leaving' : '')}
        dialogRef={dialog} aria-label="Agent 快速开始" aria-describedby={title + ' ' + detail}
        initialFocus="h2" fallbackFocus=".qd-agent-intro .qd-btn, .qh-welcome button, .qd-product-brand"
        dismissOnBackdrop onDismiss={dismiss} busy={saving || leaving}
        onKeyDown={event => {
          if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.nativeEvent.isComposing) return;
          if (event.key === 'Escape' && (stage === 'help' || stage === 'verify')) {
            if (!busy) { event.preventDefault(); back(); }
            return;
          }
          if (!browse) return;
          switch (event.key) {
            case 'ArrowLeft': navigate(index - 1); break;
            case 'ArrowRight': navigate(index + 1); break;
            case 'Home': navigate(0); break;
            case 'End': navigate(story.length - 1); break;
            default: return;
          }
          event.preventDefault();
          event.stopPropagation();
        }}>
        <div className="qaw-scene" aria-hidden="true">
          {story.map(({art}, i) => <img key={art} alt="" draggable={false} src={art} data-shown={i === index}/>)}
          {index < 2 && <span className="qaw-stars" key={index}><i/><i/><i/><i/></span>}
          {index === 0 && !reduced && <svg className="qaw-trail" viewBox="0 0 1984 794" preserveAspectRatio="xMidYMid slice">
            {/* A moving highlight follows the folds of the painted trail. */}
            <path pathLength="1000" d="M76 618 C235 532 427 540 551 454 C669 365 433 390 419 456 C395 531 748 548 936 418"/>
          </svg>}
        </div>
        <DialogCloseButton className="qd-icon-btn qaw-close" disabled={saving || leaving} label="关闭快速开始" onClick={dismiss}/>
        <div className="qaw-body" inert={leaving}>
          <div ref={content} className="qaw-story">
            {stage === 'intro' && <>
              <h2 tabIndex={-1} id={title}>{story[0].title}</h2>
              <p id={detail}>让常用的 AI 工具帮你整理笔记、拆解任务，或规划一次旅行。<br/>只需在这台电脑上连接一次，所有项目都能用。</p>
            </>}
            {stage === 'choose' && <>
              <div className="qaw-choice-head">
                <h2 tabIndex={-1} id={title}>{story[1].title}</h2>
                {!!desktopHost() && <button type="button" className="qaw-link" disabled={busy} onClick={model.retry}>
                  <Icon name="refresh" size={15}/>{busy ? '检测中…' : '重新检测'}
                </button>}
              </div>
              <p id={detail} role="status">{retry ? '本机服务暂时不可用，请重新检测。' :
                busy ? '正在检查这台电脑上的工具…' : '选好后再测试连接。还没安装？点开工具查看安装步骤。'}</p>
              <div className="qaw-tools" role="group" aria-label="选择工具">
                {AGENT_GUIDES.map(({id, name}) => {
                  const tool = tools.find(item => item.tool === id);
                  const scan = id === 'workbuddy' && !!desktopHost()?.connectWorkBuddy;
                  return <button key={id} type="button" data-tool={id} aria-label={'配置 ' + name}
                    disabled={busy} onClick={() => choose(id)}>
                    <AgentLogo agent={{id, name, color:'var(--qr-copy)'}} tool={id} size={29}/>
                    <strong>{name}</strong>
                    <small data-detected={!!tool?.installed}>{busy ? '检测中' : scan ? '扫码连接' :
                      tool?.installed ? tool.login === 'signed_out' ? '需要登录' : '已检测到' :
                      retry ? '待检测' : tool ? '安装指南' : '查看配置'}</small>
                  </button>;
                })}
              </div>
            </>}
            {stage === 'verify' && <>
              <ConnectionFlight model={model}/>
              <div aria-live="polite" aria-atomic="true">
                <h2 tabIndex={-1} id={title}>{status}</h2>
                <p id={detail} role={model.error || diagnosis || retry ? 'alert' : undefined}>{note}</p>
              </div>
              {!verified && !busy && <div className="qaw-options">
                <button type="button" className="qd-link" onClick={() => setStage('help')}>安装与登录</button>
                <button type="button" className="qd-link" onClick={() => setAdvanced({tool:guide.id})}>高级配置</button>
              </div>}
            </>}
            {stage === 'help' && <>
              <h2 tabIndex={-1} id={title}>准备好 {guide.name}</h2>
              <p id={detail}>请在 {model.os === 'mac' ? 'macOS' : 'Windows'} 上完成以下步骤，再回来检测。</p>
              <AgentSetupGuide guide={guide} os={model.os}/>
            </>}
            {stage === 'examples' && <>
              <h2 tabIndex={-1} id={title}>{story[2].title}</h2>
              <p id={detail}>连接后，试着在首页的「帮你记」里问一句。</p>
              {sampleChooser}
            </>}
            {stage === 'saved' && profile && <>
              <h2 tabIndex={-1} id={title}><span className="qaw-complete"><Icon name="check" size={21}/></span>
                {completeName} 已{canUseSample ? '连接' : '保存'}</h2>
              <p id={detail}>{!canUseSample ? '此连接可以打开讨论，暂不能自动派发任务。' :
                homeDraft ? '选一句填入首页，可以编辑，等你确认后再发送。' : '所有项目都能使用这个连接。回到首页，从「帮你记」开始提问。'}</p>
              {homeDraft && canUseSample && sampleChooser}
            </>}
          </div>
          <div className="qaw-footer">
            {browse && <div className="qaw-pager" role="group" aria-label="快速开始翻页">
              <button type="button" className="qd-icon-btn" aria-label="上一页" title="上一页" onClick={() => navigate(index-1)}><Icon name="chevron-left" size={17}/></button>
              {story.map(({title}, i) => <button type="button" className="qaw-dot" key={title} title={title}
                aria-label={'第 ' + (i+1) + ' 页，' + title} aria-current={index === i ? 'step' : undefined} onClick={() => navigate(i)}/>)}
              <button type="button" className="qd-icon-btn" aria-label="下一页" title="下一页" onClick={() => navigate(index+1)}><Icon name="chevron-right" size={17}/></button>
            </div>}
            {(stage === 'verify' || stage === 'help') && <button type="button" className="qaw-link" disabled={saving || !!workBuddyStage} onClick={back}>
              <Icon name="chevron-left" size={16}/>{stage === 'verify' ? '重选工具' : '返回连接'}
            </button>}
            <div className="qaw-actions">
              {(stage === 'intro' || stage === 'examples') && <button type="button" className="qaw-later" onClick={dismiss}>先逛逛</button>}
              {stage === 'saved' && homeDraft && canUseSample && <button type="button" className="qaw-later" onClick={dismiss}>直接进入工作台</button>}
              {primary}
            </div>
          </div>
        </div>
      </ModalDialog>, document.body);
  }
  return <AgentConnectionSetup key="quick" onClose={dismiss} onFirstConnection={saved}
    quickStart={{active:stage === 'choose' || stage === 'verify' || stage === 'help', render}}/>;
}
