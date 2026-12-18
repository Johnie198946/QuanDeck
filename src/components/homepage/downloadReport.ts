export function downloadReport(title: string, html: string) {
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url; link.download = title + '.html'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
