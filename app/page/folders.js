import { say } from './texts.js';

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const byNumber = new Intl.Collator('en', { numeric: true });

const isPicture = (name) => name.toLowerCase().endsWith('.png');

/**
 * Puts files into their folders: `{ path, file, root }` become `{ name, files, source }`.
 * With `source`, which is a handle and the way from there, the folder can be read again in a
 * later visit. It is null where the browser does not give a handle.
 */
function grouped(found) {
  const folders = new Map();
  for (const { path, file, root } of found) {
    if (!isPicture(file.name)) continue;
    // Two dropped folders can have the same name.
    const key = root ?? null;
    if (!folders.has(key)) folders.set(key, new Map());
    const inside = folders.get(key);
    if (!inside.has(path)) inside.set(path, []);
    inside.get(path).push(file);
  }
  return [...folders]
    .flatMap(([root, inside]) => [...inside].map(([path, files]) => ({ root, path, files })))
    .sort((a, b) => byNumber.compare(a.path, b.path))
    .map(({ root, path, files }) => ({
      name: path.split('/').at(-1) || say('unnamedFolder'),
      files,
      source: root && { root, path: path.split('/').slice(1) },
    }));
}

/** The folders that were chosen with an input. */
export async function foldersOf(files) {
  return grouped(
    files.map((file) => ({ path: file.webkitRelativePath.split('/').slice(0, -1).join('/'), file })),
  );
}

export const canPick = 'showDirectoryPicker' in window;

/** Asks for a folder. Null when the person cancels. */
export async function pickFolders() {
  let root;
  try {
    // With the id, the browser starts at the last place.
    root = await window.showDirectoryPicker({ id: 'pictures' });
  } catch (error) {
    if (error.name === 'AbortError') return null;
    throw error;
  }
  const found = [];
  await collectFrom(root, root.name, root, found);
  return grouped(found);
}

async function collectFrom(folder, path, root, found) {
  for await (const child of folder.values()) {
    if (child.kind === 'directory') await collectFrom(child, `${path}/${child.name}`, root, found);
    else if (isPicture(child.name)) found.push({ path, file: await child.getFile(), root });
  }
}

/** The files of a folder that was used before. The browser has to allow it already. */
export async function readSource({ root, path }) {
  let folder = root;
  for (const name of path) folder = await folder.getDirectoryHandle(name);
  const files = [];
  for await (const child of folder.values()) {
    if (child.kind === 'file' && isPicture(child.name)) files.push(await child.getFile());
  }
  return files;
}

/** The folders that were dropped, with those inside them. Call it during the event. */
export async function droppedFolders(transfer) {
  // Both have to be asked for before the event ends.
  const items = [...transfer.items]
    .filter(({ kind }) => kind === 'file')
    .map((item) => ({
      entry: item.webkitGetAsEntry(),
      handle: item.getAsFileSystemHandle?.().catch(() => null),
    }));
  const found = [];
  for (const { entry, handle } of items) {
    if (entry === null) continue;
    const root = entry.isDirectory ? ((await handle) ?? null) : null;
    await collect(entry, '', root, found);
  }
  return grouped(found);
}

async function collect(entry, path, root, found) {
  if (entry.isFile) {
    if (!isPicture(entry.name)) return;
    const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
    found.push({ path, file, root });
    return;
  }
  const reader = entry.createReader();
  const inside = path ? `${path}/${entry.name}` : entry.name;
  // gives a part of the folder each time
  for (;;) {
    const entries = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
    if (entries.length === 0) return;
    for (const child of entries) await collect(child, inside, root, found);
  }
}

/** Sorts the pictures by the numbers in their names and reads how large they are. */
export async function readClip({ name, files, source = null }) {
  const sorted = files.toSorted((a, b) => byNumber.compare(a.name, b.name));
  return { name, source, pictures: await Promise.all(sorted.map(readSize)) };
}

async function readSize(file) {
  const head = new DataView(await file.slice(0, 24).arrayBuffer());
  if (head.byteLength < 24 || SIGNATURE.some((byte, index) => head.getUint8(index) !== byte)) {
    throw new Error(`${file.name} is not a PNG file.`);
  }
  return { file, width: head.getUint32(16), height: head.getUint32(20) };
}
