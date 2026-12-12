import type { ButtonHTMLAttributes, ReactNode } from 'react';
import './media-row.css';

type MediaRowProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> & {
  thumbnail: ReactNode;
  trailing: ReactNode;
  children: ReactNode;
};

/** Single-action row. Each slot contains presentation only. */
export function MediaRowButton({ thumbnail, children, trailing, className = '', ...button }: MediaRowProps) {
  return <button {...button} type="button" className={'qd-media-row ' + className}>
    {thumbnail}{children}{trailing}
  </button>;
}
