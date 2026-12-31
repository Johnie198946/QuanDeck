import {useLayoutEffect,useRef} from 'react';
import {Icon} from './Icon';
import {useReducedEffects} from './useReducedEffects';
import './project-link-button.css';

type Props = {
  className?: string;
  project?: string;
  calendar?: {label: string; title: string};
  missing?: boolean;
  open?: boolean;
  disabled?: boolean;
  onClick: () => void;
  /** Inline source actions use the visible label as their accessible name. */
  prompt?: boolean;
};

export function ProjectLinkButton({className='', project, calendar, missing, disabled, open, prompt, onClick}: Props) {
  const flap = useRef<HTMLSpanElement>(null);
  const previous = useRef(project);
  const reduced = useReducedEffects();
  useLayoutEffect(() => {
    const changed = previous.current !== project;
    previous.current = project;
    if (!project || !changed || reduced || !flap.current) return;
    const close = flap.current.animate(
      [{scale: '1 .72'}, {scale: '1 1.08', offset: .6}, {scale: '1'}],
      {duration: 260, easing: 'ease-out'},
    );
    close.id = 'qd-link-clasp';
    return () => close.cancel();
  }, [project, reduced]);
  const state = project ? 'linked' : calendar ? 'calendar' : missing ? 'missing' : 'empty';
  const label = project || calendar?.label || (missing ? '重新选择项目' : '关联项目');
  const description = calendar?.title || (project ? '所属项目 · ' + project : '所属项目');
  return <button type="button" className={'qd-project-link ' + className} data-link={state}
    aria-label={prompt ? label : description} title={calendar?.title || label}
    aria-haspopup="dialog" aria-expanded={open} disabled={disabled} onClick={onClick}>
    <span className="qd-link-folder" aria-hidden="true">
      <span className="qd-link-page"/>
      <span ref={flap} className="qd-link-flap">
        <Icon name={project ? 'link' : calendar ? 'calendar' : 'plus'} size={12}/>
      </span>
    </span>
    <span className="qd-link-name">{label}</span>
    <Icon name="chevron-down" size={12} className="qd-link-chevron"/>
  </button>;
}
