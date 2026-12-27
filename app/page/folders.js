const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const byNumber = new Intl.Collator('en', { numeric: true });

const isPicture = (name) => name.toLowerCase().endsWith('.png');

/** Puts files into their folders: `[path, file]` pairs become `{ name, files }`. */
function grouped(pairs) {
  const folders = new Map();
  for (const [path, file] of pairs) {
    if (!isPicture(file.name)) continue;
    if (!folders.has(path)) folders.set(path, []);
    folders.get(path).push(file);
  }
  return [...folders]
    .sort(([a], [b]) => byNumber.compare(a, b))
    .map(([path, files]) => ({ name: path.split('/').at(-1) || '圖片', files }));
}

/** The folders that were chosen with the button. */
export async function foldersOf(files) {
  return grouped(
    files.map((file) => [file.webkitRelativePath.split('/').slice(0, -1).join('/'), file]),
  );
}

/** The folders that were dropped, with those inside them. Call it during the event. */
export async function droppedFolders(transfer) {
  const entries = [...transfer.items].map((item) => item.webkitGetAsEntry()).filter(Boolean);
  const pairs = [];
  for (const entry of entries) await collect(entry, '', pairs);
  return grouped(pairs);
}

async function collect(entry, path, pairs) {
  if (entry.isFile) {
    if (!isPicture(entry.name)) return;
    pairs.push([path, await new Promise((resolve, reject) => entry.file(resolve, reject))]);
    return;
  }
  const reader = entry.createReader();
  const inside = path ? `${path}/${entry.name}` : entry.name;
  // gives a part of the folder each time
  for (;;) {
    const entries = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
    if (entries.length === 0) return;
    for (const child of entries) await collect(child, inside, pairs);
  }
}

/** Sorts the pictures by the numbers in their names and reads how large they are. */
export async function readClip({ name, files }) {
  const sorted = files.toSorted((a, b) => byNumber.compare(a.name, b.name));
  return { name, pictures: await Promise.all(sorted.map(readSize)) };
}

async function readSize(file) {
  const head = new DataView(await file.slice(0, 24).arrayBuffer());
  if (head.byteLength < 24 || SIGNATURE.some((byte, index) => head.getUint8(index) !== byte)) {
    throw new Error(`${file.name} is not a PNG file.`);
  }
  return { file, width: head.getUint32(16), height: head.getUint32(20) };
}
