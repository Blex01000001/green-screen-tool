const token = document.querySelector('meta[name="token"]').content;

/** A line of JSON, followed by the files. The browser reads them only while it sends them. */
export function body(request, pictures) {
  return new Blob([`${JSON.stringify(request)}\n`, ...pictures.map(({ file }) => file)]);
}

export async function send(path, data, signal) {
  const response = await fetch(path, { method: 'POST', headers: { 'X-Token': token }, body: data, signal });
  if (response.status === 403) throw new Error('The program was started again since.');
  return response;
}
