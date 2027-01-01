import { relative, sep } from 'node:path';

// Public CI annotations may identify project sources, never the failure payload,
// a temporary directory or a dynamically generated test title.
export function failureLocation(file, line) {
  if (!file) return '';
  const name = relative(process.cwd(), file).split(sep).join('/');
  if (!/^(?:tests|desktop|scripts(?:\/runtime)?)\/[\w.-]+\.test\.(?:ts|mjs)$/.test(name)) return '';
  const location = Number.isSafeInteger(line) && line > 0 ? ',line=' + line : '';
  return `::error file=${name}${location}::Test failed in ${name}\n`;
}

export default async function* report(source) {
  for await (const {type, data} of source) {
    if (type !== 'test:fail') continue;
    const message = failureLocation(data.file, data.line);
    if (message) yield message;
  }
}
