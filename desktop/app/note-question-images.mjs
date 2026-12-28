import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createKnowledgeFileReader } from "./knowledge-attachment-text.mjs";
import { decodeApplePhoto } from "./attachment-preview.mjs";
import limits from './question-limits.json' with {type:'json'};

const imageRef = /!\[[^\]\n]*\]\(attachment:([\w-]+)\)/gu;
const maxBytes = 8 * 1024 * 1024;
const maxAttachments = 4;
const numbers = /^\s*(?:~~)?(\d+)[.)、．）]\s*/u;
const bullet = /^\s*[-*+]\s+/u;

export function hasSelectedNotePictures(quote) {
  return typeof quote === "string" && Array.from(quote.matchAll(imageRef)).length > 0;
}

export function requestsNoteImages(question) {
  if (
    /(?:不用|不必|无需|不要|别).{0,8}(?:看|读|识别|分析|描述).{0,12}(?:图片|截图|照片|附件图)/u.test(
      question,
    )
  )
    return false;
  return /(?:读图|看图说|识图)|(?:看|读|识别|辨认|描述|解释|解读|分析|比较|检查|核对|提取).{0,30}(?:截图|照片|图片|配图|这张图|附图|图中|图里)|(?:截图|照片|图片|配图|这张图|附图|图中|图里).{0,22}(?:什么|写[的了着]|文字|显示|颜色|内容|几种|几个|几只|几何|区别|哪里|哪里错|是什么)/u.test(
    question,
  );
}

function listBlocks(note) {
  const blocks = [];
  const todoLines = new Set(
    (note.todos ?? []).filter((todo) => !todo.follows).map((todo) => todo.lineIndex),
  );
  let offset = 0,
    block,
    fence = "",
    blank = false;
  for (const [index, line] of note.body.split("\n").entries()) {
    const start = offset;
    offset += line.length + 1;
    const delimiter = line.trimStart().match(/^(`{3,}|~{3,})/u)?.[1];
    if (delimiter) {
      if (!fence) fence = delimiter;
      else if (delimiter[0] === fence[0] && delimiter.length >= fence.length) fence = "";
      block = undefined;
      continue;
    }
    if (fence) continue;
    if (!line.trim()) {
      blank = true;
      continue;
    }
    const number = line.match(numbers)?.[1];
    if (number || todoLines.has(index) || (bullet.test(line) && !block?.number)) {
      block = { number, start, end: start + line.length };
      blocks.push(block);
    } else if (
      /^\s*#{1,6}\s/u.test(line) ||
      (blank && !/^\s/u.test(line) && !bullet.test(line) && !line.includes("](attachment:"))
    ) {
      block = undefined;
    } else if (block) block.end = start + line.length;
    blank = false;
  }
  return blocks;
}

export function imageType(bytes) {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
    return "image/png";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  if (["GIF87a", "GIF89a"].includes(bytes.subarray(0, 6).toString("ascii"))) return "image/gif";
  if (
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WEBP"
  )
    return "image/webp";
}

// Resolve inferred images from the saved selection, requested numbered item,
// and explicitly selected reference passages against the stored note and exact revision.
function implicitImageFiles(input, library) {
  const selectedPictures = hasSelectedNotePictures(input.selection?.quote);
  if (!selectedPictures && !requestsNoteImages(input.question)) return [];
  const active =
    library?.notes.filter((n) => !n.archivedAt && !library.deletedNoteIds?.includes(n.id)) ?? [];
  const current = active.find((n) => n.id === input.noteId);
  const files = new Map();
  function collect(note, source) {
    for (const match of source.matchAll(imageRef)) {
      const file = note.attachments?.find((entry) => entry.id === match[1]);
      if (!file) throw Error("原文引用的图片附件已移除，请重新选择。");
      files.set(note.id + "\n" + file.id, { file, noteId: note.id, title: note.title });
    }
  }
  const named = [...new Set(Array.from(input.question.matchAll(/《([^》]+)》/gu), (m) => m[1]))];
  const requested = [
    ...new Set(Array.from(input.question.matchAll(/第\s*(\d+)\s*[条项号]/gu), (m) => m[1])),
  ];
  let selected;
  if (
    current &&
    input.revision === current.revision &&
    Number.isSafeInteger(input.selection?.offset) &&
    input.selection.offset >= 0 &&
    current.body.slice(
      input.selection.offset,
      input.selection.offset + input.selection.quote.length,
    ) === input.selection.quote
  ) {
    selected = {
      start: input.selection.offset,
      end: input.selection.offset + input.selection.quote.length,
    };
  }
  if (selectedPictures) {
    if (!current || !selected) throw Error("图片选区或笔记版本已变化，请保存后重新选择。");
    collect(current, current.body.slice(selected.start, selected.end));
    return [...files.values()];
  }
  const referencesOnly = /(?:仅|只)(?:看|读|识别|分析|描述|比较)?(?:所选)?(?:参考|引用)/u.test(
    input.question,
  );
  const scopes = named.length
    ? named.map((title) => {
        const matches = active.filter((n) => n.title === title);
        if (matches.length !== 1)
          throw Error("读图笔记的标题重复或已变化，请打开目标笔记并重新选择。");
        return matches[0];
      })
    : [current];
  if (requested.length && !referencesOnly) {
    for (const note of scopes) {
      if (!note || (note === current && !selected))
        throw Error("选段或笔记版本已变化，请先保存并重新选择读图条目。");
      for (const number of requested) {
        const candidates = listBlocks(note).filter((b) => b.number === number);
        const picked =
          candidates.length === 1
            ? candidates[0]
            : note === current &&
              selected &&
              candidates.find((b) => selected.start >= b.start && selected.start <= b.end);
        if (!picked) throw Error("找不到唯一的第" + number + "条，请选中目标条目的文字后读图。");
        collect(note, note.body.slice(picked.start, picked.end));
      }
    }
  } else if (selected && scopes.includes(current) && !referencesOnly) {
    collect(current, current.body.slice(selected.start, selected.end));
    if (!files.size) {
      const containing = listBlocks(current).find(
        (b) => selected.start >= b.start && selected.end <= b.end,
      );
      if (containing) collect(current, current.body.slice(containing.start, containing.end));
    }
  }
  for (const ref of input.memoryRefs ?? []) {
    if (ref.kind !== "passage") continue;
    const note = active.find((n) => n.id === ref.noteId && n.revision === ref.revision);
    if (
      !note ||
      !Number.isSafeInteger(ref.start) ||
      !Number.isSafeInteger(ref.end) ||
      ref.start < 0 ||
      ref.end <= ref.start ||
      ref.end > note.body.length
    )
      throw Error("读图参考选段已变化，请重新选择。");
    if (!named.length || scopes.includes(note)) collect(note, note.body.slice(ref.start, ref.end));
  }
  if (!files.size)
    throw Error("所选原文、条目或参考选段中没有可读取的笔记图片。请保存后选择图片所在条目。");
  return [...files.values()];
}

function explicitFiles(refs, library) {
  if (!Array.isArray(refs) || refs.length > maxAttachments) throw Error("每次最多选择 4 个笔记附件。");
  const selected = new Map();
  for (const ref of refs) {
    const note = library?.notes.find(note => ref && note.id === ref.noteId && !note.archivedAt &&
      !library.deletedNoteIds?.includes(note.id) && note.revision === ref.revision);
    const file = note?.attachments?.find(file => file.id === ref.fileId);
    if (!file) throw Error("所选笔记附件已变化，请重新选择。");
    selected.set(note.id + "\n" + file.id, { noteId: note.id, title: note.title, file });
  }
  return [...selected.values()];
}

// Resolve just the images attached to this specific, saved chat turn. Do not
// infer pictures from the note body, other turns, or a renderer-supplied path.
export function studioImageFiles(input, library) {
  const {imageIds, noteId, revision, requestId} = input;
  const note = library?.notes.find(n => n.id === noteId && !n.archivedAt && n.revision === revision && !library.deletedNoteIds?.includes(noteId));
  const turn = note?.studio?.turns.find(t => t.id === requestId);
  const brief=input.photoBrief;
  if (input.mode !== 'note' || input.pictures || input.interpret || input.workspace || input.operation ||
      !turn || turn.question !== input.question || turn.mode !== input.mode || turn.stopped || turn.error || turn.dismissed || turn.result ||
      brief!==turn.media?.photoBrief || brief!==undefined&&(
        !['briefing','research','management','notes'].includes(brief)||note.studio.kind!=='note'||input.direct||
        turn.channel!==input.channel||input.channel!==(brief==='notes'?undefined:brief)||
        input.work&&input.work.action!=='talk'||input.recognizeOriginal||input.flight||input.planBrief||input.dialogue) ||
      !!turn.direct !== !!input.direct || !Array.isArray(imageIds) || !imageIds.length || imageIds.length > (brief?limits.photoCount:maxAttachments) ||
      new Set(imageIds).size !== imageIds.length || JSON.stringify(turn.media?.imageIds) !== JSON.stringify(imageIds) ||
      imageIds.some(id => typeof id !== 'string' || !note.attachments.some(file => file.id === id && /^image\/(?:png|jpeg|webp|gif|heic|heif)$/i.test(file.type)))) {
    throw Error('图片或对话已变化，请重新选择。');
  }
  return {note,turn,files:imageIds.map(id=>note.attachments.find(file=>file.id===id))};
}

export async function readStudioImages(input, library, readAttachment, tool) {
  const {imageIds,noteId,revision}=input;
  studioImageFiles(input,library);
  const attachmentRefs = imageIds.map(fileId => ({noteId, revision, fileId}));
  const {images} = await readNoteQuestionAttachments({attachmentRefs}, library, readAttachment, tool);
  if (images.length !== imageIds.length) throw Error('未能读取本轮图片，请重新选择。');
  return images.map(image => image.url);
}

export async function verifiedPhoto(file,readAttachment){
  if(!Number.isSafeInteger(file.size)||file.size<=0||file.size>limits.photoFileMegabytes*1024*1024)
    throw Error('「'+file.name+'」为空或超过单张 25 MB 的限制。');
  let bytes;
  try { bytes = Buffer.from(await readAttachment(file.id)); }
  catch { throw Error("无法读取图片「" + file.name + "」，请检查附件后重试。"); }
  if (bytes.length !== file.size || (file.sha256 &&
    createHash("sha256").update(bytes).digest("hex") !== file.sha256.toLowerCase()))
    throw Error("「" + file.name + "」的图片内容与已保存的版本不一致，请重新选择。");
  return bytes;
}

export async function applePhotoJpeg(file,bytes){
  const folder = await mkdtemp(join(tmpdir(),"quandeck-note-question-"));
  try {
    const source = join(folder, /heif/i.test(file.type+' '+file.name) ? "picture.heif" : "picture.heic");
    await writeFile(source,bytes,{mode:0o600});
    return await decodeApplePhoto(source,join(folder,"picture.jpg"),2048);
  } finally {
    await rm(folder,{recursive:true,force:true});
  }
}

export async function readNoteQuestionAttachments(input, library, readAttachment, tool) {
  if (input.attachmentRefs !== undefined && !Array.isArray(input.attachmentRefs)) throw Error("所选笔记附件格式无效。");
  const explicit = !!input.attachmentRefs?.length;
  const files = explicit ? explicitFiles(input.attachmentRefs, library) : implicitImageFiles(input, library);
  if (files.length > maxAttachments) throw Error("每次最多读取 4 个附件，请缩小选择范围。");
  if (files.length && !readAttachment) throw Error("当前客户端未连接笔记附件存储。");
  const images = [], texts = [], attachments = [];
  const textReader = createKnowledgeFileReader({ readBytes: readAttachment });
  let total = 0;
  for (const { file, noteId, title } of files) {
    const apple = /^image\/hei[cf]$/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
    const convert = apple && process.platform === "darwin";
    if (convert && file.size > 25 * 1024 * 1024) throw Error("「" + file.name + "」超过 25 MB，请先缩小原图。");
    if (!Number.isSafeInteger(file.size) || file.size <= 0 ||
      (!convert && total+file.size > maxBytes))
      throw Error("本轮所选附件合计最多支持 8 MB，请缩小选择范围。");
    if (!convert) total += file.size;
    if (explicit && !apple && !file.type?.startsWith("image/")) {
      const result = await textReader.read(file);
      if (!result.text?.trim()) {
        const reason = result.status === "unsupported" ? "当前客户端无法读取这种文件" :
          result.status === "empty" ? "未提取到文字" : "读取失败或文件与保存版本不一致";
        throw Error("「" + file.name + "」" + reason + "，请重新选择附件。");
      }
      const text = result.text;
      const partial = result.status === "partial";
      texts.push({ id: file.id, noteId, name: file.name, text, partial });
      attachments.push({ name: file.name, kind: "text", bytes: Buffer.byteLength(text), partial });
      continue;
    }
    if (tool !== "codex") throw Error("「" + file.name + "」需要图片输入；当前连接暂未支持，请选择 Codex 连接。");
    let bytes=await verifiedPhoto(file,readAttachment);
    if (convert) {
      bytes=await applePhotoJpeg(file,bytes);
      total += bytes.length;
      if (total > maxBytes) throw Error("本轮所选附件合计最多支持 8 MB，请缩小选择范围。");
    }
    const type = imageType(bytes);
    if (!type || type !== (convert ? "image/jpeg" : file.type)) throw Error("「" + file.name + "」不是可读取的 PNG、JPEG、GIF 或 WebP 图片。");
    images.push({ noteId, id: file.id, name: file.name, title, url: "data:" + type + ";base64," + bytes.toString("base64") });
    attachments.push({ name: file.name, kind: "image", bytes: bytes.length });
  }
  return { images, texts, attachments };
}
