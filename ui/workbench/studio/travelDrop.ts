import type {DragEvent} from 'react';

// Preview from MIME types only. Leave drop handling and validation with the
// receiving editor. Capture also clears a parent cue if a child handles drop.
function clear(event: DragEvent<HTMLElement>) {
  delete event.currentTarget.dataset.tripDrop;
}

export function travelDropCue(target: 'ideas' | 'pictures' | 'source' | 'map') {
  return {
    onDragOverCapture(event: DragEvent<HTMLElement>) {
      const node = event.target as Element;
      const types = event.dataTransfer.types;
      const allowed = target === 'ideas' || target === 'map'
        ? (target === 'map' || !node.closest('input,textarea,[contenteditable],.qds-tile,.qds-suggestion,.qds-place-capture'))
          && types.some(type => type === 'Files' || type === 'text/plain' || type === 'text/uri-list')
        : types.includes('Files');
      if (!allowed) return clear(event);
      // Native search fields only accept plain text by default.
      if (target === 'map') event.preventDefault();
      if (!event.currentTarget.dataset.tripDrop) event.currentTarget.dataset.tripDrop = target;
    },
    onDragLeaveCapture(event: DragEvent<HTMLElement>) {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) clear(event);
    },
    onDropCapture: clear,
    onDragEndCapture: clear,
  };
}
