import { safeDiscussionUrl } from '../../src/data/discussion';
import { Icon } from '../../src/components/ui/Icon';
import './review-development.css';

type ResultLink = { label: string; url: string };

function linkTitle(url: URL, label: string) {
  if (url.hostname.toLowerCase() === 'github.com') {
    const [, owner, repository, type, id] = url.pathname.split('/');
    if (owner && repository && type === 'commit' && /^[a-f0-9]{7,40}$/i.test(id ?? '')) {
      return '查看提交 ' + id.slice(0, 7);
    }
    if (owner && repository && type === 'pull' && /^\d+$/.test(id ?? '')) return '查看 PR #' + id;
    if (owner && repository && !type) return label || owner + '/' + repository;
  }
  return label || url.hostname + url.pathname;
}

export function ReviewResultLinks({ links = [], body = '' }: { links?: ResultLink[]; body?: string }) {
  const byUrl = new Map<string, string>();
  const add = ({ url, label }: ResultLink) => {
    const safe = safeDiscussionUrl(url);
    if (safe && !byUrl.has(safe)) byUrl.set(safe, linkTitle(new URL(safe), (label || '').trim()));
  };
  links.forEach(add);
  // Agent reports sometimes include their only repository or PR reference inline.
  for (const match of body.matchAll(/https?:\/\/github\.com\/[A-Za-z0-9_.~%/+#?=&-]+/gi)) {
    add({ url: match[0].replace(/[.]+$/, ''), label: '' });
  }
  if (!byUrl.size) return null;
  return <nav className="qmr-result-links" aria-label="交付链接">
    {Array.from(byUrl, ([href, title]) => <a key={href} href={href} target="_blank" rel="noopener noreferrer">
      <Icon name="link" size={14}/><span>{title}</span><Icon name="external" size={12}/>
    </a>)}
  </nav>;
}
