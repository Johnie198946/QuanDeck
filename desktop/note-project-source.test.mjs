import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { mkdtemp, mkdir, realpath, rm, symlink, link, writeFile } from "node:fs/promises";
import { createProjectFileAccess } from "./app/note-project-source.mjs";

async function fixture(t) {
  const dir = await realpath(await mkdtemp(path.join(tmpdir(), "quandeck-project-files-")));
  t.after(() => rm(dir, { force: true, recursive: true }));
  const root = path.join(dir, "project");
  await mkdir(root);
  return { dir, root, access: createProjectFileAccess({ projectId: "p", directory: root }) };
}
const list = (access, path = "") => access.call("list_project_directory", { path });
const read = (access, path, options = {}) => access.call("read_project_file", { path, ...options });

test("binding a directory performs no I/O; only the Agent requested file and range are returned", async (t) => {
  const { root } = await fixture(t);
  const directory = path.join(root, "new");
  const access = createProjectFileAccess({ projectId: "p", directory });
  assert.ok(access);
  await mkdir(directory);
  await writeFile(path.join(directory, "design.md"), "earlier\nrequested\nlater");
  assert.deepEqual((await list(access)).content.entries, [{ name: "design.md", type: "file" }]);
  const { file, content } = await read(access, "design.md", { startLine: 2, lineCount: 1 });
  assert.equal(content.text, "requested");
  assert.equal(content.totalLines, 3);
  assert.deepEqual(file, {
    path: "design.md",
    startLine: 2,
    endLine: 2,
    sha256: createHash("sha256").update("requested").digest("hex"),
  });
  assert.equal(createProjectFileAccess({ projectId: "p" }), undefined);
});

test("request-time project identity, Git ignores, linked files, secret files and boundary checks", async (t) => {
  const { dir, root, access } = await fixture(t);
  execFileSync("git", ["init", "-q", root]);
  const put = (p, v = "content") => writeFile(path.join(root, p), v);
  await put(".gitignore", "ignore/\n*.log\n");
  await put("foo.log");
  await mkdir(path.join(root, "ignore"));
  await put("ignore/secret.js");
  await put("config.json", '{"label":"demo"}');
  await put("credentials.json");
  await put("private.js", "const API_KEY = 'DO_NOT_SHARE'");
  const external = path.join(dir, "external.txt");
  await writeFile(external, "outside");
  await symlink(external, path.join(root, "s.txt"));
  await link(external, path.join(root, "h.txt"));
  const { entries } = (await list(access)).content;
  for (const name of ["ignore", "foo.log", "s.txt", ".git", "credentials.json"])
    assert.ok(!entries.some((e) => e.name === name), name);
  for (const p of [
    "foo.log",
    "ignore/secret.js",
    "s.txt",
    "h.txt",
    "../external.txt",
    "/etc/passwd",
    ".git/config",
    "credentials.json",
    "private.js",
    "bad\\file",
  ])
    await assert.rejects(read(access, p), p);
  assert.equal((await read(access, "config.json")).content.text, '{"label":"demo"}');
  let valid = true;
  const guarded = createProjectFileAccess({
    projectId: "p",
    directory: root,
    isCurrent: () => valid,
  });
  await list(guarded);
  valid = false;
  await assert.rejects(read(guarded, "config.json"), /关联已变更/);
  await assert.rejects(access.call("run_command", {}));
  await assert.rejects(read(access, "config.json", { lineCount: 201 }));
});
