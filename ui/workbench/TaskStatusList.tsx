import { HomeTaskRecord } from '../../src/components/homepage/HomeTaskRecord';
import { useState } from 'react';
import { boardStates, type BoardCard } from '../../src/components/homepage/homeBoardData';
import { Icon } from '../../src/components/ui/Icon';

interface Props {
  cards: BoardCard[];
  openCard: (card: BoardCard) => void;
}

export function TaskStatusList({ cards, openCard }: Props) {
  const [closed, setClosed] = useState<BoardCard['state'][]>([]);
  return <div className="qr-work-list" aria-label="全部工作">
    {(Object.keys(boardStates) as BoardCard['state'][]).map(state => {
      const rows = cards.filter(card => card.state === state);
      if (!rows.length) return null;
      const expanded = !closed.includes(state);
      return <section key={state} aria-label={boardStates[state]}>
        <button type="button" className="qr-work-heading" data-state={state} aria-expanded={expanded}
          onClick={() => setClosed(previous => previous.includes(state) ? previous.filter(item => item !== state) : [...previous, state])}>
          <span className={'qhb-dot '+state}/><strong>{boardStates[state]}</strong><small>{rows.length}</small>
          <Icon name={expanded ? 'chevron-down' : 'chevron-right'} size={13}/>
        </button>
        {expanded && rows.map(card => <HomeTaskRecord key={card.key} card={card} open={openCard}/>)}
      </section>;
    })}
  </div>;
}
