import { useState } from 'react';
import { LoadingState } from './LoadingState';
import './web-preview-frame.css';

/** Keep the remote page isolated. The load event stops the indicator, but
 * cannot tell us whether a cross-origin site permits embedding. */
export function WebPreviewFrame({src, title, credentialless}: {
  src: string; title: string; credentialless?: boolean;
}) {
  const [loaded, setLoaded] = useState('');
  return <div className="qd-web-preview-frame">
    <iframe key={src} title={title} sandbox="allow-scripts" referrerPolicy="no-referrer"
      {...(credentialless ? {credentialless:''} : {})}
      src={src} onLoad={() => setLoaded(src)} onError={() => setLoaded(src)}/>
    {loaded !== src && <LoadingState size="inline">正在打开网页</LoadingState>}
  </div>;
}
