import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { ProjectCover } from '../../src/components/projects/ProjectOverview';
import { Icon } from '../../src/components/ui/Icon';
import type { Snapshot } from '../../src/data/types';
import { projectCoverColors } from './projectCoverColors';
import './project-cover-picker.css';

type Props = { project?: Snapshot['project']; onChoose: (color?: string) => void; disabled?: boolean };

export function ProjectCoverPicker({ project, onChoose, disabled }: Props) {
  const [open, setOpen] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const label = project ? '更换项目图标' : '选择新项目图标';

  useEffect(() => {
    if (!open) return;
    const buttons = panel.current;
    const initial = buttons?.querySelector<HTMLButtonElement>('button[aria-pressed=true]') ?? buttons?.querySelector<HTMLButtonElement>('button');
    initial?.focus({ preventScroll: true });
    const dismiss = (event: PointerEvent) => {
      if (!host.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!open) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      toggle.current?.focus({ preventScroll: true });
      return;
    }
    const choices = Array.from(panel.current?.querySelectorAll('button') ?? []);
    const index = choices.indexOf(event.target as HTMLButtonElement);
    if (index < 0 || !choices.length) return;
    const next = { ArrowLeft: (index + choices.length - 1) % choices.length, ArrowRight: (index + 1) % choices.length, Home: 0, End: choices.length - 1 };
    if (Object.prototype.hasOwnProperty.call(next, event.key)) {
      event.preventDefault();
      choices[next[event.key as keyof typeof next]].focus();
    }
  }

  return <div className={'qpc-picker ' + (project ? 'qpc-edit' : 'qpc-create')} ref={host}
    onKeyDown={onKeyDown} onBlur={event => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
    {!project && <button type="button" className="qr-primary-action qr-inbox-create" aria-label="创建项目" onClick={() => { setOpen(false); onChoose(); }}>
      <Icon name="plus" size={15}/>新建项目
    </button>}
    <button ref={toggle} type="button" className="qpc-toggle" aria-label={label} title={label}
      aria-disabled={disabled || undefined} aria-expanded={open} aria-haspopup="dialog" aria-controls={open ? panelId : undefined}
      onClick={() => { if (!disabled) setOpen(!open); }}>
      {project?.color ? <ProjectCover project={project}/> : <Icon name="chevron-down" size={project ? 13 : 15}/>}
    </button>
    {open && <div ref={panel} id={panelId} className="qpc-panel" role="dialog" aria-label={label}>
      <strong>{project ? '项目图标' : '选择图标并新建项目'}</strong>
      <div className="qpc-colors">{projectCoverColors.map(item =>
        <button key={item.value} type="button" aria-label={'使用' + item.name + '图标' + (project ? '' : '新建项目')}
          aria-pressed={project ? project.color?.toLowerCase() === item.value : undefined}
          onClick={() => {
            setOpen(false);
            toggle.current?.focus({ preventScroll: true });
            onChoose(item.value);
          }}>
          <ProjectCover project={{id: item.value, name: item.name, color: item.value}}/>
          <span>{item.name}</span>
        </button>
      )}</div>
    </div>}
  </div>;
}
