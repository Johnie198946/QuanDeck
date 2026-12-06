import { useEffect, useMemo, useRef, useState } from 'react';
import { listResultContinuations, type ResultContinuationChoice, type ResultContinuationInput, type ResultContinuationPin } from '../../data/resultContinuation';
import { noteReferenceOutputs, type NoteReferenceOutput } from '../../data/noteReferenceOutputs';
import type { KnowledgeNote } from '../../data/knowledgeNotes';
import { readKnowledge } from '../../data/knowledgeStore';
import { resultTime } from '../../data/results';
import type { OutputAttachment, Snapshot } from '../../data/types';
import { desktopHost, type ResultFilePreview } from '../../integration/desktop';
import { Icon } from '../ui/Icon';

type FileCheck = { preview: ResultFilePreview; error?: undefined } | { preview?: undefined; error: string };
interface PickerRow {
  id: string;
  title: string;
  body: string;
  at: string;
  detail: string;
  version?: number;
  artifact?: ResultContinuationChoice;
  text?: NoteReferenceOutput;
}
type SelectedSource = { id: string; choice?: PickerRow; key: string };

function fileError(error: unknown) {
  return (error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : '') || '无法读取成果文件';
}

function useResultPreviews(sources: SelectedSource[]) {
  const previewFiles = desktopHost()?.previewResultFiles;
  const cache = useRef(new Map<string, Promise<FileCheck>>());
  const [results, setResults] = useState<Record<string, FileCheck>>({});

  useEffect(() => {
    let active = true;
    const keys = new Set(sources.map(source => source.key));
    for (const key of cache.current.keys()) if (!keys.has(key)) cache.current.delete(key);
    setResults(current => Object.keys(current).some(key => !keys.has(key))
      ? Object.fromEntries(Object.entries(current).filter(([key]) => keys.has(key))) : current);
    for (const {choice, key} of sources) {
      if (!choice?.artifact || !previewFiles) continue;
      let pending = cache.current.get(key);
      if (!pending) {
        const {projectId, artifactId, hash} = choice.artifact.pin;
        pending = previewFiles(projectId, artifactId, hash).then(
          preview => ({preview}),
          error => ({error: fileError(error)}),
        );
        cache.current.set(key, pending);
      }
      void pending.then(result => {
        if (active) setResults(current => current[key] === result ? current : {...current, [key]:result});
      });
    }
    return () => { active = false; };
  }, [sources, previewFiles]);
  return results;
}

export function useNoteContinuation(project: Snapshot | undefined, notes: KnowledgeNote[], noteId: string,
  projects: Snapshot[], text: string, initialArtifactId?: string) {
  const [enabled, setEnabled] = useState(!!initialArtifactId);
  const [ids, setIds] = useState<string[]>(() => initialArtifactId ? [initialArtifactId] : []);
  const [requirement, setRequirement] = useState(text);
  const [attempts, setAttempts] = useState<Record<string, number>>({});
  const pickedTextHashes = useRef(new Map<string,string>());
  const choices = useMemo((): PickerRow[] => {
    if (!enabled || !project) return [];
    const artifacts = listResultContinuations(project).map(artifact => ({
      id:artifact.pin.artifactId, title:artifact.title, body:artifact.body, at:artifact.at, version:artifact.version,
      detail:artifact.taskTitle + ' · ' + sourceStatus(artifact), artifact,
    }));
    const replies = noteReferenceOutputs(notes,noteId,project,projects).map(text => ({
      id:text.id, title:text.title, body:text.body, at:text.at,
      detail:({note:'选段回答',reply:'会话回复',output:'任务正文'})[text.kind] + ' · ' + text.source, text,
    }));
    return [...artifacts, ...replies].sort((a,b) => Date.parse(b.at)-Date.parse(a.at));
  }, [enabled,project,notes,noteId,projects]);
  const sources = useMemo(() => {
    if (!enabled) return [];
    const byId = new Map(choices.map(choice => [choice.id, choice]));
    return ids.map(id => {
      const choice = byId.get(id);
      return {id, choice, key: JSON.stringify([choice?.artifact?.pin.projectId, id, choice?.artifact?.pin.hash || choice?.text?.hash, attempts[id]])};
    });
  }, [enabled, ids, choices, attempts]);
  const checks = useResultPreviews(sources);
  const available = !!desktopHost()?.previewResultFiles && !!desktopHost()?.freezeResultFiles;
  const request = requirement.trim();
  function checkSelection() {
    if (!available && sources.some(source => source.choice?.artifact)) return '请在支持成果引用的桌面客户端中发送。';
    if (!sources.length) return '请勾选要引用的成果，或取消「引用已有成果」。';
    for (const {choice, key} of sources) {
      if (!choice) return '请移除已不可用的成果。';
      if (choice.text && pickedTextHashes.current.get(choice.id) !== choice.text.hash) return '引用正文刚有更新，请重新勾选。';
      if (checks[key]?.error) return '请在「' + choice.title + '」下重新核对文件，或取消勾选这项成果。';
    }
    if (sources.some(source => source.choice?.artifact && !checks[source.key]?.preview)) return '所选文件核对完成后即可继续。';
    if (!request) return '请填写这次的开发要求。';
    if (request.length > 8000) return '请将开发要求缩短到 8000 字以内。';
    return '';
  }
  const issue = enabled ? checkSelection() : '';

  function toggle(id: string) {
    const selected = choices.find(choice => choice.id === id)?.text;
    if (selected) pickedTextHashes.current.set(id,selected.hash);
    setIds(current => current.includes(id) ? current.filter(old => old !== id) : [...current, id]);
  }
  function reload(id: string) {
    setAttempts(current => ({...current, [id]:(current[id] ?? 0) + 1}));
  }
  async function freeze(listProjects: () => Promise<Snapshot[]>) {
    const freezeFiles = desktopHost()?.freezeResultFiles;
    if (!enabled || issue) throw Error(issue || '请先选择要引用的成果。');
    const frozen: {pin:ResultContinuationPin; files:OutputAttachment[]}[] = [];
    const textSources: NoteReferenceOutput[] = [];
    // Re-read note answers at dispatch; another window may have edited or deleted a selected answer.
    const latestText = new Map<string,NoteReferenceOutput>();
    if (sources.some(source => source.choice?.text)) {
      const [knowledge, snapshots] = await Promise.all([readKnowledge(), listProjects()]);
      const destination = snapshots.find(row => row.project.id === project?.project.id && !row.project.deletedAt);
      if (!destination) throw Error('目标项目已变化，请重新选择。');
      for (const row of noteReferenceOutputs(knowledge.notes,noteId,destination,snapshots)) latestText.set(row.id,row);
    }
    for (const {id, choice, key} of sources) {
      if (choice?.text) {
        const fresh = latestText.get(id);
        if (!fresh || fresh.hash !== pickedTextHashes.current.get(id)) throw Error('引用正文刚有更新，请重新勾选。');
        textSources.push(fresh);
        continue;
      }
      const preview = checks[key]?.preview;
      if (!choice?.artifact || !preview || !freezeFiles) throw Error('成果已变化，请重新核对。');
      const {pin} = choice.artifact;
      try {
        const files = await freezeFiles(pin.projectId, id, pin.hash, preview.fingerprint);
        frozen.push({pin, files});
      } catch (error) {
        reload(id);
        throw Error(choice.title + ' · v' + choice.version + '：' + fileError(error));
      }
    }
    const files = [...new Map(frozen.flatMap(source => source.files).map(file => [file.id, file])).values()];
    const origin: ResultContinuationInput = frozen.length === 1 && !textSources.length ? {...frozen[0].pin, requirement:request} : {
      requirement:request, ...(textSources.length && {textSources}), sources:frozen.map(source => ({...source.pin, fileIds:source.files.map(file => file.id)})),
    };
    return {files, origin};
  }
  return {enabled, setEnabled, choices, sources, checks, toggle, reset:() => setIds([]), reload,
    available, requirement, setRequirement, freeze, issue};
}

function sourceStatus(choice: ResultContinuationChoice) {
  if (choice.historical) return '历史版本，仅作参考';
  if (choice.returned) return '已退回，仅作参考';
  return choice.status === 'accepted' ? '已验收' : '候选，待验收';
}

export function NoteResultContinuation({model, busy}: {model: ReturnType<typeof useNoteContinuation>; busy: boolean}) {
  const {choices, sources, checks} = model;
  return <section className="qd-note-continuation" aria-label="成果续做">
    <label className="qd-continuation-toggle"><input type="checkbox" checked={model.enabled} disabled={busy}
      onChange={event => model.setEnabled(event.target.checked)}/>引用已有成果</label>
    {model.enabled && <>
      <fieldset className="qd-continuation-picker" aria-label="来源成果与版本" disabled={busy}>
        <legend>来源成果与版本 <span aria-live="polite">已选 {sources.length} 项</span></legend>
        {choices.length ? <div className="qd-continuation-choices">
          {choices.map(choice => {
            const id = choice.id;
            const selected = sources.find(source => source.id === id);
            const check = selected && checks[selected.key];
            return <div className="qd-continuation-option" key={id}>
              <label className="qd-continuation-row">
                <input type="checkbox" value={id} checked={!!selected} onChange={() => model.toggle(id)}/>
                <span><strong>{choice.title}</strong><small>{choice.detail} · {resultTime(choice.at)}</small></span>
                {choice.version !== undefined && <span className="qd-continuation-version">v{choice.version}</span>}
              </label>
              {selected && (check?.preview || choice.text) && <details className="qd-continuation-source">
                <summary><Icon name="chevron-right" size={14}/>{choice.text ? '预览正文' : '预览正文与文件'}
                  <small>{check?.preview?.files.length ? check.preview.files.length + ' 个文件' : '仅正文'}</small></summary>
                <div className="qd-continuation-preview">
                  <pre>{choice.body || '这版成果没有正文。'}</pre>
                  {!!check?.preview?.files.length && <ul aria-label="成果文件">{check.preview.files.map(file =>
                    <li key={file.name + file.sha256}>{file.name}</li>)}</ul>}
                </div>
              </details>}
              {check?.error ? <p role="alert">{check.error} <button type="button" className="qd-link"
                disabled={busy} onClick={() => model.reload(id)}>重新核对文件</button></p>
                : selected && choice.artifact && model.available && !check?.preview && <p role="status">正在核对成果文件…</p>}
            </div>;
          })}
        </div> : <p role="status">这个项目目前没有可用于开发的成果。可以更换目标项目。</p>}
      </fieldset>
      {!model.available && sources.some(source => source.choice?.artifact) && <p role="alert">此客户端不能核对成果文件，请使用支持此功能的桌面版。</p>}
      {sources.filter(source => !source.choice).map(({id}) =>
        <p key={id} role="alert">所选成果已不可用。 <button type="button" className="qd-link" disabled={busy}
          onClick={() => model.toggle(id)}>移除该项</button></p>)}
      <label className="qd-handoff-field">这次的开发要求
        <textarea rows={3} maxLength={8000} disabled={busy} value={model.requirement}
          onChange={event => model.setRequirement(event.target.value)} placeholder="写下要结合所选成果完成的事。"/>
      </label>
      {model.requirement.trim().length > 8000 && <p role="alert">请将这次的开发要求缩短到 8000 字以内。</p>}
    </>}
  </section>;
}
