import { Icon } from '../../src/components/ui/Icon';
import type { ReadingUpdate } from './readingUpdates';

const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function ReadingUpdateEntry({ update }: { update: ReadingUpdate }) {
  const date = new Date(update.at);
  const revision = update.id.startsWith('change-');
  const icon = update.id.startsWith('answer-') ? 'reply' : update.id.startsWith('progress-') ? 'clock' : 'pencil';
  return <li className="qr-update-entry">
    <span className="qr-update-symbol" aria-hidden="true"><Icon name={icon} size={15}/></span>
    <div className="qr-update-copy">
      {revision ? <span className="qr-change-sr">{update.label}</span> :
        <strong className="qr-update-label">{update.label}</strong>}
      {update.text && <p className="qr-update-new">
        <span className="qr-update-green-check" aria-hidden="true"><Icon name="check" size={10}/></span>
        <span><span className="qr-change-sr">更新内容：</span>{update.text}</span>
      </p>}
      {(update.before || revision && update.text) && <p className="qr-update-before">
        <span className="qr-change-sr">原内容：</span>{update.before ? <del>{update.before}</del> : <span>--</span>}
      </p>}
      {Number.isFinite(date.getTime()) && <time dateTime={update.at}>{dateFormat.format(date)}</time>}
    </div>
  </li>;
}
