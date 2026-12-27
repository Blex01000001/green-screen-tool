const token = document.querySelector('meta[name="token"]').content;

export const SERVER_GONE = '連不到工具。請確認黑色視窗還開著，或重新執行 combine-video.bat。';

/** A line of JSON, followed by the files. The browser reads them only while it sends them. */
export function body(request, pictures) {
  return new Blob([`${JSON.stringify(request)}\n`, ...pictures.map(({ file }) => file)]);
}

export function send(path, data, signal) {
  return fetch(path, { method: 'POST', headers: { 'X-Token': token }, body: data, signal });
}
