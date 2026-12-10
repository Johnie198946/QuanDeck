import { desktopHost } from "../integration/desktop";

const prefix = "quandeck.experience.v1:";
const changed = "quandeck:experiences-changed";
type Part = { version: number; raw: string | null };

function host() {
  return typeof window === "undefined" ? undefined : desktopHost();
}

function browserPart(part: string): Part {
  const stored = globalThis.localStorage.getItem(prefix + part);
  if (stored === null) return { version: 0, raw: null };
  const split = stored.indexOf("\n");
  const version = Number(stored.slice(0, split));
  if (split < 1 || !Number.isSafeInteger(version) || version <= 0) throw Error("经验存档版本无效");
  return { version, raw: stored.slice(split + 1) };
}

export async function readPart(part: string): Promise<Part> {
  const native = host();
  if (!native) return browserPart(part);
  if (!native.readExperiencePart) throw Error("客户端暂不支持经验存储");
  return native.readExperiencePart(part);
}

export async function experienceVersions(): Promise<Record<string, number>> {
  const native = host();
  if (native) {
    if (!native.experienceVersions) throw Error("客户端暂不支持经验存储");
    return native.experienceVersions();
  }
  const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))
    .filter((key): key is string => !!key && key.startsWith(prefix))
    .map((key) => key.slice(prefix.length));
  return Object.fromEntries(keys.map((key) => [key, browserPart(key).version]));
}

async function writePart(part: string, version: number, raw: string, sourceVersion?: number) {
  const native = host();
  if (native) {
    if (!native.compareExperiencePart) throw Error("客户端暂不支持经验存储");
    return native.compareExperiencePart(part, version, raw, sourceVersion);
  }
  const commit = () => {
    if (browserPart(part).version !== version) return false;
    if (part.startsWith("s:") && browserPart("p:" + part.slice(2)).version !== sourceVersion)
      return false;
    localStorage.setItem(prefix + part, version + 1 + "\n" + raw);
    window.dispatchEvent(new Event(changed));
    return true;
  };
  const locks = globalThis.navigator?.locks;
  return locks ? locks.request(prefix, commit) : commit();
}

/** Mutations are recomputed against the latest revision after a racing window writes. */
export async function updatePart<T, R>(
  part: string,
  initial: () => T,
  fn: (value: T) => { changed: boolean; result: R },
): Promise<R> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const row = await readPart(part),
      data: T = row.raw === null ? initial() : JSON.parse(row.raw);
    const step = fn(data);
    if (!step.changed || (await writePart(part, row.version, JSON.stringify(data))))
      return step.result;
  }
  throw Error("经验刚从另一个窗口更新，请重试");
}

export async function writeRollup(
  part: string,
  expected: number,
  data: { schema: 1; sourceVersion: number; rows: unknown[] },
) {
  return writePart(part, expected, JSON.stringify(data), data.sourceVersion);
}

export function subscribeExperiences(listener: () => void) {
  const native = host();
  if (native?.onExperiencesChanged) return native.onExperiencesChanged(listener);
  const crossWindow = (e: StorageEvent) => {
    if (!e.key || e.key.startsWith(prefix)) listener();
  };
  window.addEventListener(changed, listener);
  window.addEventListener("storage", crossWindow);
  return () => {
    window.removeEventListener(changed, listener);
    window.removeEventListener("storage", crossWindow);
  };
}
