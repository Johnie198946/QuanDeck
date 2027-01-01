import { blobFromBytes } from '../../data/blobFromBytes';
import { useEffect, useMemo, useRef, useState } from 'react';
import { readOutputBlob } from '../../data/outputFiles';
import { KNOWLEDGE_FILES, type KnowledgeNote } from '../../data/knowledgeNotes';
import type { OutputAttachment } from '../../data/types';
import { desktopHost } from '../../integration/desktop';
import { Icon, type IconName } from '../ui/Icon';
import { viewportObserver } from '../ui/viewport';
import { useNoteCover } from '../../../ui/workbench/coverStore';
import { isNotePicture } from './noteDraft';
import { ImageLoading } from '../ui/LoadingState';
import { usePictureQueue } from './PaperPictures';

// The list, editor and reader can display the same image. Keep one source URL
// while any surface uses it, including across a Strict Mode effect replay.
type Picture = { owners: number; url: Promise<string> };
const pictures = new Map<string, Picture>();

// A single visible photo grid can otherwise launch a native HEIC conversion
// for every cell at once. Pass each slot directly to the next waiting reader.
const pendingPictures: Array<() => void> = [];
let activePictures = 0;
async function readPreview(load: () => Promise<Blob>, thumbnail: boolean) {
  if (activePictures < 2) activePictures++;
  else await new Promise<void>(start => {
    if (thumbnail) pendingPictures.push(start);
    else pendingPictures.unshift(start);
  });
  try {
    return await load();
  } finally {
    const next = pendingPictures.shift();
    if (next) next();
    else activePictures--;
  }
}

export const isPreviewableNotePicture = (file: {type:string; name?:string}) => isNotePicture(file) || /^image\/hei[cf]$/i.test(file.type) || /\.hei[cf]$/i.test(file.name ?? '');

export function acquireNotePicture(noteId: string, file: OutputAttachment, size?: 'thumbnail'|'enlarged') {
  const key = JSON.stringify([noteId, file.id, file.type, file.size, file.sha256, size]);
  let picture = pictures.get(key);
  if (!picture) {
    const host = desktopHost();
    const original = () => host?.readKnowledgeImage
      ? host.readKnowledgeImage(noteId, file.id).then(bytes => blobFromBytes(bytes, file.type))
      : readOutputBlob(KNOWLEDGE_FILES, file.id);
    const preview = host?.readKnowledgePicturePreview;
    const blob = preview && (size || !isNotePicture(file))
      ? readPreview(async () => {
          // A queued image may have disappeared on navigation or on scroll.
          if (picture?.owners === 0) throw new DOMException('预览已关闭', 'AbortError');
          try {
            const bytes = await preview(noteId, file.id, size !== 'thumbnail');
            return blobFromBytes(bytes, 'image/jpeg');
          } catch (error) {
            if (picture?.owners && isNotePicture(file)) return original();
            throw error;
          }
        }, size === 'thumbnail')
      : original();
    picture = { owners: 0, url: blob.then(bytes => URL.createObjectURL(bytes)) };
    pictures.set(key, picture);
  }
  const entry = picture;
  entry.owners++;
  return {
    url: entry.url,
    release() {
      entry.owners--;
      queueMicrotask(() => {
        if (entry.owners || pictures.get(key) !== entry) return;
        pictures.delete(key);
        void entry.url.then(url => URL.revokeObjectURL(url), () => {});
      });
    },
  };
}

const observeCover = viewportObserver('250px');

function useVisiblePicture(noteId: string, file: OutputAttachment, keepLoaded: boolean, thumbnail = false) {
  const element = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  const [src, setSrc] = useState('');
  useEffect(() => {
    const target = element.current;
    if (target) return observeCover(target, near => {
      if (near || !keepLoaded) setVisible(near);
    });
  }, [keepLoaded]);
  useEffect(() => {
    setSrc('');
    if (!visible) return;
    let active = true;
    const handle = acquireNotePicture(noteId, file, thumbnail?'thumbnail':undefined);
    void handle.url.then(url => { if (active) setSrc(url); }, () => {});
    return () => { active = false; handle.release(); };
  }, [noteId, file.id, file.type, file.size, file.sha256, visible, thumbnail]);
  return { element, src, clear: () => setSrc('') };
}

type ImageProps = { noteId: string; file: OutputAttachment; alt: string; className?: string; thumbnail?: boolean };

export function DeferredNoteImage(props: ImageProps) {
  const queue = usePictureQueue();
  return queue ? <PaperImage key={JSON.stringify([props.noteId,props.file.id,props.file.size,props.thumbnail])} {...props} queue={queue}/> : <VisibleImage {...props}/>;
}

// The paper shares its viewport and decode budget with travel albums. A
// large JPEG gets a reading-size preview. NoteImage opens/copies the original.
function PaperImage({ noteId, file, alt, className, thumbnail, queue }: ImageProps & {
  queue: NonNullable<ReturnType<typeof usePictureQueue>>;
}) {
  const ref = useRef<HTMLImageElement>(null);
  const [failed, fail] = useState(false);
  const [reading, setReading] = useState(false);
  useEffect(() => {
    const el = ref.current!;
    let live = true, picture: ReturnType<typeof acquireNotePicture> | undefined;
    el.setAttribute('aria-busy', 'true');
    const cancel = queue(el, async () => {
      setReading(true);
      try {
        picture = acquireNotePicture(noteId, file, thumbnail ? 'enlarged' : undefined);
        const src = await picture.url;
        if (!live) return;
        el.src = src;
        await el.decode();
        if (live) { el.removeAttribute('aria-busy'); setReading(false); }
      } catch {
        if (live) fail(true);
      }
    });
    return () => { live = false; cancel(); picture?.release(); };
  }, [queue, noteId, file.id, file.type, file.size, file.sha256, thumbnail]);
  if (failed) return <span>{alt} · 图片暂不可用</span>;
  return <span className="qd-paper-picture">
    <img ref={ref} decoding="async" alt={alt} className={className} data-note-image={file.id}/>
    {reading&&<ImageLoading/>}
  </span>;
}

function VisibleImage({ noteId, file, alt, className, thumbnail }: ImageProps) {
  const { element, src } = useVisiblePicture(noteId, file, true,thumbnail);
  return <span ref={element}><img src={src || undefined} decoding="async" alt={alt} className={className} data-note-image={file.id}/></span>;
}

function LocalCover({ noteId, file, icon }: { noteId: string; file: OutputAttachment; icon: IconName }) {
  const { element, src, clear } = useVisiblePicture(noteId, file, false, true);
  return <span className="qd-note-thumbnail has-picture" ref={element} aria-hidden="true">
    {src ? <img src={src} alt="" decoding="async" onError={clear}/> : <Icon name={icon} size={16}/>}
  </span>;
}

export function NoteThumbnail({ note, icon = 'pencil' }: { note: KnowledgeNote; icon?: IconName }) {
  const cover = useNoteCover(note.coverId);
  const picture = useMemo(() => {
    if (!note.attachments.length) return;
    const files = new Map(note.attachments.filter(isPreviewableNotePicture).map(file => [file.id, file]));
    for (const reference of note.body.matchAll(/!\[[^\]\n]*\]\(attachment:([\w-]+)\)/g)) {
      const match = files.get(reference[1]);
      if (match) return match;
    }
  }, [note.attachments, note.body]);
  if (cover) return <span className="qd-note-thumbnail has-picture" aria-hidden="true"><img src={cover} alt="" decoding="async"/></span>;
  return picture ? <LocalCover key={note.id + ':' + picture.id} noteId={note.id} file={picture} icon={icon}/>
    : <span className="qd-note-thumbnail" aria-hidden="true"><Icon name={icon} size={16}/></span>;
}
