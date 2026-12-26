import type { ButtonHTMLAttributes, ReactNode } from 'react';

type DirectoryCardProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'type'> & {
  heading: ReactNode;
  picture: ReactNode;
  summary?: string;
  metadata: ReactNode;
  summaryId?: string;
  pictureClassName?: string;
};

/** Secondary actions (pin, delete, change cover) belong beside this button. */
export function DirectoryCard({
  heading, picture, summary, metadata, summaryId, pictureClassName, className, ...button
}: DirectoryCardProps) {
  return <button {...button} type="button" className={['qdir-open', 'qd-directory-card', className].filter(Boolean).join(' ')}>
    <span className={['qdir-picture', pictureClassName].filter(Boolean).join(' ')} aria-hidden="true">{picture}</span>
    <strong className="qr-project-name">{heading}</strong>
    {summary !== undefined && <span className="qdir-summary" id={summaryId}>{summary}</span>}
    <span className="qdir-meta">{metadata}</span>
  </button>;
}
