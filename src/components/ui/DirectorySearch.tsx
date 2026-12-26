import { useRef, type ReactNode, type RefObject } from 'react';
import { Icon } from './Icon';
import './directory-search.css';

type Props = {
  label: string;
  inputRef?: RefObject<HTMLInputElement | null>;
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
  onClear?: () => void;
  onNext?: () => void;
  onEnter?: () => void;
  autoFocus?: boolean;
  children?: ReactNode;
};

export function DirectorySearch({label, inputRef, placeholder, value, onChange, onClear, onNext, onEnter, autoFocus, children}: Props) {
  const localField = useRef<HTMLInputElement>(null);
  const field = inputRef ?? localField;
  function clear() {
    onChange('');
    onClear?.();
    field.current?.focus();
  }
  return <div className="qd-directory-field">
    <Icon name="search" size={16}/>
    <input ref={field} aria-label={label} placeholder={placeholder ?? label} autoFocus={autoFocus}
      autoComplete="off" maxLength={200} value={value} onChange={event=>onChange(event.target.value)}
      onKeyDown={event=>{
        if (event.nativeEvent.isComposing) return;
        if (event.key==='Escape' && value) {
          event.preventDefault();
          event.stopPropagation();
          clear();
        } else if (event.key==='Enter' && onEnter) {
          event.preventDefault();
          onEnter();
        } else if (event.key==='ArrowDown' && onNext) {
          event.preventDefault();
          onNext();
        }
      }}/>
    {!!value && <button type="button" className="qd-field-clear" aria-label="清空搜索" title="清空搜索" onClick={clear}><Icon name="close" size={14}/></button>}
    {children}
  </div>;
}
