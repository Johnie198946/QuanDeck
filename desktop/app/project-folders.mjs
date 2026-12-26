import path from 'node:path';
import {createHash, randomUUID} from 'node:crypto';
import {constants} from 'node:fs';
import {access, lstat, mkdir, readFile, realpath, rename, unlink, writeFile} from 'node:fs/promises';

const hash = value => createHash('sha256').update(value).digest('hex');
const personal = 'personal-knowledge';
const locationError = '项目文件夹不可用，请到「我的设置 → 数据管理」重新选择保存位置。';
const downloadsError = '不能在「下载」或它的子文件夹中保存项目，请换一个位置。';
const compare = value => process.platform === 'linux' ? value : value.normalize('NFC').toLowerCase();
const within = (parent, child) => {
  const relative = path.relative(compare(parent), compare(child));
  return !relative || (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative));
};

// A title is one portable filename component, never a path. Leave room for a
// collision suffix and an extension on filesystems with a 255-byte limit.
export function fileStem(value, fallback = '未命名项目') {
  const clean = value.normalize('NFC').trim().replace(/[<>:"/\\|?*\x00-\x1f\x7f]/gu, '-')
    .replace(/^[. ]+/u, '').replace(/[. ]+$/u, '');
  let stem = '';
  for (const char of clean) {
    if (Buffer.byteLength(stem + char) > 220) break;
    stem += char;
  }
  stem = stem.replace(/[. ]+$/u, '') || fallback;
  return /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\s*\.|$)/iu.test(stem) ? '_' + stem : stem;
}

async function identity(directory) {
  const info = await lstat(directory, {bigint:true});
  if (!info.isDirectory() || compare(await realpath(directory)) !== compare(directory))
    throw Error(locationError);
  return String(info.dev) + ':' + String(info.ino);
}

async function availableName(stem, create) {
  for (let i = 1; i <= 10000; i++) {
    const name = i === 1 ? stem : stem + ' (' + i + ')';
    try { return await create(name); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  throw Error('同名文件过多，请更换名称或保存位置。');
}

// This registry belongs to this installation. Restoring a project backup must
// never authorize a path on a different machine. Never adopt an existing folder
// based on its name alone, even for a deleted or renamed project.
export function createProjectFolders({userData, downloads, home, readProject, devices}) {
  const config = path.join(userData, 'project-folders-v1.json');
  const defaultRoot = path.join(userData, '项目文件');
  let queue = Promise.resolve();
  function serial(work) {
    const result = queue.then(work);
    queue = result.catch(() => {});
    return result;
  }
  async function read() {
    try {
      const info = await lstat(config);
      if (!info.isFile() || info.nlink!==1) throw Error(locationError);
      const raw=await readFile(config);
      const sealed=raw.subarray(0,4).toString()==='QDF1';
      const state=JSON.parse(sealed ? await devices.readFolders(raw) : raw.toString('utf8'));
      if (state.version !== 1 || !path.isAbsolute(state.root) || !Array.isArray(state.entries)) throw Error(locationError);
      if (devices && !sealed) await persist(state);
      return state;
    } catch (e) {
      if (e.code === 'ENOENT') return {version:1, root:defaultRoot, entries:[]};
      throw Error(locationError);
    }
  }
  async function persist(state) {
    const temporary = config + '.' + randomUUID();
    const json=JSON.stringify(state);
    await writeFile(temporary, devices ? await devices.protectFolders(json) : json, {flag:'wx', mode:0o600});
    try { await rename(temporary, config); }
    catch (error) { await unlink(temporary).catch(()=>{}); throw error; }
  }
  async function outsideDownloads(directory) {
    for (const base of new Set([downloads, path.join(home, 'Downloads')])) {
      if (within(base, directory) || within(await realpath(base).catch(()=>base), directory))
        throw Error(downloadsError);
    }
  }
  async function checkRoot(state) {
    if (!state.identity && state.root === defaultRoot) {
      await outsideDownloads(defaultRoot);
      state.root = path.join(await realpath(userData), '项目文件');
      await outsideDownloads(state.root);
      await mkdir(state.root, {mode:0o700}).catch(e=>{if(e.code !== 'EEXIST')throw e;});
    }
    await outsideDownloads(state.root);
    const stamp = await identity(state.root);
    if (state.identity && state.identity !== stamp) throw Error(locationError);
    state.identity = stamp;
    await access(state.root, constants.W_OK | constants.X_OK);
  }
  function project(id) {
    if (id === personal) return {id, name:'个人笔记'};
    const record = typeof id === 'string' && id && readProject(id);
    if (!record || record.id !== id || record.deletedAt || typeof record.name !== 'string' || !record.name.trim())
      throw Error('项目已移除，请重新选择。');
    return record;
  }
  async function ensure(state, id, stem, reselected = false, existingOnly = false) {
    const owner = hash(id);
    const found = state.entries.find(entry => entry.owner === owner && entry.stem === stem &&
      entry.root === state.root && entry.parent === state.identity);
    if (found) {
      const directory = path.join(state.root, found.name);
      if (path.dirname(directory) !== state.root) throw Error(locationError);
      await outsideDownloads(directory);
      const stamp = await identity(directory).catch(error=>{
        if (!reselected || (error.code !== 'ENOENT' && error.message !== locationError)) throw error;
      });
      if (stamp === found.identity) {
        await access(directory, constants.W_OK | constants.X_OK);
        return directory;
      }
      // Automatic writes stop at a moved/replaced folder. Explicitly picking
      // its parent again can allocate a fresh folder, never adopt a replacement.
      if (!reselected) throw Error(locationError);
    }
    if (existingOnly) return;
    return availableName(stem, async name => {
      const directory = path.join(state.root, name);
      await outsideDownloads(directory);
      await mkdir(directory, {mode:0o700});
      const stamp = await identity(directory);
      state.entries.unshift({owner,stem,name,root:state.root,parent:state.identity,identity:stamp});
      return directory;
    });
  }
  async function resolve(id) {
    const state = await read();
    const stem = fileStem(project(id).name);
    const count = state.entries.length;
    await checkRoot(state);
    const directory = await ensure(state, id, stem);
    if (count !== state.entries.length) await persist(state);
    if (fileStem(project(id).name) !== stem) throw Error('项目名称已改变，请重试。');
    return directory;
  }
  async function automatic(id, directory) {
    if (!directory) return true;
    if (compare(directory) === compare(path.join(userData, 'Agent Projects', hash(id)))) return true;
    const state = await read();
    return state.entries.some(e => e.owner === hash(id) && compare(path.join(e.root,e.name)) === compare(directory));
  }
  function guarded(work) {
    return serial(work).catch(error => {
      if (error.code) throw Error(locationError);
      throw error;
    });
  }
  const status = state => ({root:state.root, custom:compare(state.root) !== compare(defaultRoot)});
  return {
    status: () => guarded(async () => status(await read())),
    prepare: ids => guarded(async () => {
      if (!ids.length) return;
      const state = await read();
      const count = state.entries.length;
      await checkRoot(state);
      let issue;
      for (const id of ids) {
        try { await ensure(state,id,fileStem(project(id).name)); }
        catch (error) { issue ??= error; }
      }
      if (count !== state.entries.length) await persist(state);
      if (issue) throw issue;
    }),
    choose: (selected, ids) => guarded(async () => {
      if (typeof selected !== 'string' || !path.isAbsolute(selected) || /[\0\r\n]/u.test(selected)) throw Error(locationError);
      await outsideDownloads(selected);
      const root = await realpath(selected);
      if (root === path.parse(root).root || [home,userData].some(dir=>compare(dir)===compare(root)))
        throw Error('请选择专门保存项目的文件夹。');
      const state = {...await read(), root, identity:undefined};
      await checkRoot(state);
      for (const id of ids) await ensure(state,id,fileStem(project(id).name),true);
      await persist(state);
      return status(state);
    }),
    root: () => guarded(async () => {
      const state = await read();
      await checkRoot(state);
      return state.root;
    }),
    directory: id => guarded(() => resolve(id)),
    // Typing must never allocate a folder, adopt a replacement or change the registry.
    existing: id => guarded(async () => {
      const state = await read();
      if (!state.identity) return;
      await checkRoot(state);
      return ensure(state, id, fileStem(project(id).name), false, true);
    }),
    automatic: (id, directory) => guarded(() => automatic(id, directory)),
    checkWorkspace: async directory => {
      await outsideDownloads(directory);
      await outsideDownloads(await realpath(directory));
    },
    save: input => guarded(async () => {
      const {projectId, title, format, text} = input ?? {};
      if (!['html','md','csv','json'].includes(format) || typeof title !== 'string' || title.length > 1024 ||
          typeof text !== 'string' || !text.length) throw Error('导出内容无效，请重新生成。');
      const directory = await resolve(projectId ?? personal);
      return availableName(fileStem(title,'文档'), async name => {
        const file = path.join(directory, name + '.' + format);
        await writeFile(file, text, {flag:'wx', mode:0o600});
        return file;
      });
    }),
  };
}
