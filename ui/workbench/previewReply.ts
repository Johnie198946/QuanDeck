export function cleanPreviewAnswer(answer: string) {
  return answer.replace(/(?:\r?\n){2}\*本地示例回答\*\s*$/u, '');
}
