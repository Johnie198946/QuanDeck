import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, readdir, realpath } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";

const git = promisify(execFile);
const denied =
  /^(?:node_modules|vendor|dist|target|\.git|build|secrets?|credentials?|private_keys|\.env.*)$/i;
const privateFile =
  /(?:^|[-._])(?:credentials?|passwords?|keystore|private[_-]?keys?|api[_-]?keys?|access[_-]?token|service[_-]?account)(?:$|[-._])|\.(?:pem|key|p12|pfx|kdbx|jks)$/i;
const secret =
  /-----BEGIN (?:[\w ]+ )?PRIVATE KEY-----|\bAKIA[0-9A-Z]{16}\b|\b(?:sk-(?:proj-)?[a-zA-Z0-9_-]{20,}|gh[pousr]_[a-zA-Z0-9]{20,}|github_pat_[a-zA-Z0-9_]{20,}|xox[baprs]-[0-9A-Za-z-]{20,})\b|\b(?:[a-z0-9_]*(?:api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret|password|passwd|authorization))\s*["']?\s*[:=]\s*["'][^"'\s\n]{6,}["']|:\/\/[^\s/:@]+:[^\s/@]+@/i;
const maxFile = 4 * 1024 * 1024;
const allowedName = (name) =>
  !!name &&
  !name.startsWith(".") &&
  !denied.test(name) &&
  !privateFile.test(name) &&
  !/[\\:\x00-\x1f\x7f]/u.test(name);

const listName = "list_project_directory",
  readName = "read_project_file";
const schema = (properties, required) => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});
const integer = (min) => ({ type: "integer", minimum: min });
const tools = [
  {
    type: "function",
    name: listName,
    description:
      "List names in one directory of the linked project. Use an empty path for the root. Follow nextOffset to see more.",
    inputSchema: schema({ path: { type: "string" }, offset: integer(0) }, ["path"]),
  },
  {
    type: "function",
    name: readName,
    description:
      "Read the requested lines of one text file in the linked project, including source, design documents or configuration. Paths are relative to the project root.",
    inputSchema: schema(
      {
        path: { type: "string" },
        startLine: integer(1),
        lineCount: { type: "integer", minimum: 1, maximum: 200 },
      },
      ["path"],
    ),
  },
];
const fail = (message) => {
  throw new Error(message);
};
const checkInt = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;

// Honor local Git ignore rules without enumerating the tree or reading any source.
async function visiblePaths(root, paths, signal) {
  if (!paths.length) return [];
  const marker = await lstat(path.join(root, ".git")).catch((e) => {
    if (e.code !== "ENOENT") throw e;
  });
  if (!marker) return paths;
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^git_/i.test(k)));
  env.GIT_OPTIONAL_LOCKS = "0";
  let stdout;
  try {
    const check = git(
      "git",
      ["-c", "core.fsmonitor=false", "-C", root, "check-ignore", "--stdin", "-z"],
      { signal, timeout: 2500, windowsHide: true, env, maxBuffer: 1024 * 1024 },
    );
    check.child.stdin.on("error", () => {}); // Process exit is reported by the command promise.
    check.child.stdin.end(paths.join("\0") + "\0");
    ({ stdout } = await check);
  } catch (e) {
    if (e.code === 1) return paths;
    fail("无法核对项目忽略规则");
  }
  const ignored = new Set(stdout.split("\0"));
  return paths.filter((p) => !ignored.has(p));
}

async function requestedText(file, signal) {
  const stat = await lstat(file);
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > maxFile) fail("该文件无法作为项目文本读取");
  const handle = await open(
    file,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
  );
  try {
    const current = await handle.stat();
    if (
      current.dev !== stat.dev ||
      current.ino !== stat.ino ||
      !current.isFile() ||
      current.nlink !== 1 ||
      current.size !== stat.size ||
      (await realpath(file)) !== file
    )
      fail("文件已变更");
    const bytes = Buffer.alloc(current.size);
    for (let offset = 0; offset < bytes.length;) {
      signal?.throwIfAborted();
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) fail("文件已变更");
      offset += bytesRead;
    }
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (text.includes("\0") || secret.test(text)) fail("该文件含有二进制数据或凭据");
    return text;
  } finally {
    await handle.close();
  }
}

// Created by the native main process from the project's saved binding. No disk I/O
// occurs until the Agent asks for a particular directory or file.
export function createProjectFileAccess({ projectId, directory, isCurrent = () => true }) {
  if (
    !projectId ||
    !directory ||
    !path.isAbsolute(directory) ||
    path.normalize(directory) === path.parse(directory).root
  )
    return undefined;
  const root = path.normalize(directory);
  return {
    projectId,
    directory: root,
    tools,
    async call(name, args, signal) {
      if (
        !tools.some((t) => t.name === name) ||
        !args ||
        typeof args.path !== "string" ||
        args.path.length > 4096
      )
        fail("无效项目文件请求");
      const listing = name === listName,
        relative = args.path;
      if (relative ? !relative.split("/").every(allowedName) : !listing)
        fail("仅可读取关联项目中的普通文件");
      const current = async () => {
        signal?.throwIfAborted();
        if (!(await isCurrent())) fail("项目目录关联已变更");
      };
      await current();
      const target = path.join(root, relative);
      if (
        (await realpath(target)) !== target ||
        (relative && !(await visiblePaths(root, [relative], signal)).length)
      )
        fail("该路径不在可读范围内");
      if (listing) {
        const offset = args.offset ?? 0;
        if (!checkInt(offset, 0, Number.MAX_SAFE_INTEGER)) fail("目录偏移无效");
        const items = (await readdir(target, { withFileTypes: true }))
          .filter((e) => allowedName(e.name) && (e.isFile() || e.isDirectory()))
          .sort((a, b) => a.name.localeCompare(b.name));
        const page = items.slice(offset, offset + 100),
          visible = new Set(
            await visiblePaths(
              root,
              page.map((e) => path.posix.join(relative, e.name)),
              signal,
            ),
          );
        await current();
        if ((await realpath(target)) !== target) fail("目录已变更");
        return {
          content: {
            entries: page
              .filter((e) => visible.has(path.posix.join(relative, e.name)))
              .map((e) => ({ name: e.name, type: e.isDirectory() ? "directory" : "file" })),
            nextOffset: offset + page.length < items.length ? offset + page.length : null,
          },
        };
      }
      const startLine = args.startLine ?? 1,
        count = args.lineCount ?? 80;
      if (!checkInt(startLine, 1, Number.MAX_SAFE_INTEGER) || !checkInt(count, 1, 200))
        fail("请求行范围无效");
      const lines = (await requestedText(target, signal)).split(/\r?\n/);
      await current();
      if (startLine > lines.length) fail("起始行超出文件范围");
      const selected = [];
      let bytes = 0;
      for (const line of lines.slice(startLine - 1, startLine - 1 + count)) {
        const n = Buffer.byteLength(line) + 1;
        if (bytes + n > 64000) break;
        selected.push(line);
        bytes += n;
      }
      if (!selected.length) fail("该行过长");
      const text = selected.join("\n"),
        endLine = startLine + selected.length - 1;
      return {
        content: { path: relative, startLine, endLine, totalLines: lines.length, text },
        file: {
          path: relative,
          startLine,
          endLine,
          sha256: createHash("sha256").update(text).digest("hex"),
        },
      };
    },
  };
}
