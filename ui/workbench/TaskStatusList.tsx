import { HomeTaskRecord } from '../../src/components/homepage/HomeTaskRecord';
import { useState } from 'react';
import { boardLanes, type BoardCard } from '../../src/data/projections/homeBoardData';
import { Icon } from '../../src/components/ui/Icon';

interface Props {
  cards: BoardCard[];
  scoped?:boolean;
  openCard: (card: BoardCard) => void;
}

export function TaskStatusList({ cards, openCard, scoped }: Props) {
  const [closed, setClosed] = useState<BoardCard['state'][]>([]);
  return <div className="qr-work-list" aria-label="全部工作">
    {boardLanes(cards).map(([state,label]) => {
      const rows = cards.filter(card => card.state === state);
      if (!rows.length) return null;
      const expanded = !closed.includes(state);
      return <section key={state} aria-label={label}>
        <button type="button" className="qr-work-heading" data-state={state} aria-expanded={expanded}
          onClick={() => setClosed(previous => previous.includes(state) ? previous.filter(item => item !== state) : [...previous, state])}>
          <span className={'qhb-dot '+state}/><strong>{label}</strong><small>{rows.length}</small>
          <Icon name={expanded ? 'chevron-down' : 'chevron-right'} size={13}/>
        </button>
        {expanded && rows.map(card => <HomeTaskRecord scoped={scoped} grouping={label} key={card.key} card={card} open={openCard}/>)}
      </section>;
    })}
  </div>;
}
