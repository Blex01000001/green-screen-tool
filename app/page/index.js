import { droppedFolders, foldersOf, readClip } from './folders.js';
import { Patches } from './patches.js';
import { Preview } from './preview.js';
import { LookSettings } from './look.js';
import { SERVER_GONE, body, send } from './server.js';

const find = (id) => document.getElementById(id);
const form = find('form');
const clips = [];
const look = new LookSettings(() => preview.refresh());
const patches = new Patches({
  onChange: () => {
    find('save').hidden = true;
    preview.refresh();
  },
  showOriginal: () => preview.showOriginal(),
  showPicture: (index) => preview.showIndex(index),
  backgroundOf: (clip) => greens.get(clip && chosen(clip)?.[0])?.color,
});
const preview = new Preview(look, patches, (clip) => {
  for (const other of clips) other.row.classList.toggle('current', other === clip);
});
let isExporting = false;
/** Whether the numbers and sizes allow a video. */
let isReady = false;
/** From the first chosen picture of a folder to what is known of its background: `green`, `color`. */
const greens = new WeakMap();

const isKeyed = () => find('keyed').checked;
const kind = () => (isKeyed() ? 'webm' : 'mp4');

// ---------- folders ----------

/** The chosen pictures of a folder, or null while its numbers make no sense. */
function chosen({ pictures, first, last, every }) {
  if (![first, last, every].every((input) => input.checkValidity())) return null;
  if (first.valueAsNumber > last.valueAsNumber) return null;
  return pictures
    .slice(first.valueAsNumber - 1, last.valueAsNumber)
    .filter((_, index) => index % every.valueAsNumber === 0);
}

function numberInput(value, max, label) {
  const input = document.createElement('input');
  Object.assign(input, { type: 'number', min: 1, max, step: 1, required: true, value });
  input.setAttribute('aria-label', label);
  return input;
}

function button(text, title, onClick) {
  const element = document.createElement('button');
  Object.assign(element, { type: 'button', textContent: text, title });
  element.setAttribute('aria-label', title);
  element.addEventListener('click', onClick);
  return element;
}

function labelled(before, input, after) {
  const label = document.createElement('label');
  label.append(`${before} `, input, ` ${after}`);
  return label;
}

function addClip({ name, pictures }) {
  const count = pictures.length;
  const clip = {
    name,
    pictures,
    first: numberInput(1, count, `${name}：從第幾張`),
    last: numberInput(count, count, `${name}：到第幾張`),
    every: numberInput(1, count, `${name}：每幾張取一張`),
    row: document.createElement('li'),
    note: document.createElement('p'),
  };
  const title = document.createElement('strong');
  title.textContent = name;
  title.title = name;
  clip.up = button('↑', '往前移', () => move(clip, -1));
  clip.down = button('↓', '往後移', () => move(clip, 1));
  const header = document.createElement('header');
  header.append(title, clip.up, clip.down, button('✕', '移除', () => remove(clip)));
  const range = document.createElement('div');
  range.className = 'range';
  range.append(
    labelled('從第', clip.first, '張'),
    labelled('到第', clip.last, '張'),
    labelled('每', clip.every, '張取 1 張'),
  );
  clip.row.className = 'clip';
  clip.row.append(header, range, clip.note);
  // Shows the picture that is being chosen.
  clip.first.addEventListener('input', () => update(clip, 0));
  clip.last.addEventListener('input', () => update(clip, -1));
  clip.every.addEventListener('input', () => update());
  clips.push(clip);
  find('clips').append(clip.row);
}

function move(clip, by) {
  const from = clips.indexOf(clip);
  clips.splice(from, 1);
  clips.splice(from + by, 0, clip);
  find('clips').append(...clips.map(({ row }) => row));
  update();
}

function remove(clip) {
  clips.splice(clips.indexOf(clip), 1);
  clip.row.remove();
  update();
}

async function addFolders(reading) {
  const problems = [];
  find('add-problem').textContent = '';
  try {
    const folders = await reading;
    if (folders.length === 0) problems.push('這裡面沒有 PNG 圖片。');
    for (const folder of folders) {
      try {
        addClip(await readClip(folder));
      } catch (error) {
        console.error(error);
        problems.push(`「${folder.name}」裡有讀不到的 PNG，沒有加入。`);
      }
    }
  } catch (error) {
    console.error(error);
    problems.push('讀不到這個資料夾，請再試一次。');
  }
  find('add-problem').textContent = problems.join('');
  update();
}

// ---------- everything that depends on the choices ----------

const sizeOf = ({ width, height }) => `${width}×${height}`;

/** Shows the first (0) or last (-1) chosen picture of `clip` when it is given. */
function update(clip, end) {
  const parts = clips.map((each) => ({ clip: each, pictures: chosen(each) }));
  const wanted = parts.find(({ pictures }) => pictures)?.pictures[0];
  isReady = clips.length > 0;
  for (const { clip: each, pictures } of parts) {
    const other = pictures?.find((picture) => sizeOf(picture) !== sizeOf(wanted));
    const total = each.pictures.length;
    if (!pictures) {
      each.note.textContent = `數字要在 1 到 ${total} 之間，開頭不能在結尾之後。`;
    } else if (other) {
      each.note.textContent = `圖片大小是 ${sizeOf(other)}，和第一張的 ${sizeOf(wanted)} 不同，不能接在一起。`;
    } else {
      each.note.textContent = `共 ${total} 張，用 ${pictures.length} 張，${sizeOf(pictures[0])}`;
    }
    const isWrong = !pictures || other !== undefined;
    each.note.classList.toggle('problem', isWrong);
    if (isWrong) isReady = false;
    each.up.disabled = each === clips[0];
    each.down.disabled = each === clips.at(-1);
  }

  const rate = find('rate').checkValidity() ? find('rate').valueAsNumber : null;
  const frames = parts.flatMap(({ clip: each, pictures }) =>
    (pictures ?? []).map((picture) => ({ clip: each, picture, first: pictures[0] })),
  );
  const summary = find('summary');
  summary.classList.toggle('problem', rate === null);
  if (rate === null) {
    summary.textContent = '每秒的張數要在 1 到 60 之間。';
  } else if (clips.length === 0) {
    summary.textContent = '還沒有加入資料夾。';
  } else {
    summary.textContent = `共 ${frames.length} 張，長 ${(frames.length / rate).toFixed(1)} 秒。`;
  }
  if (rate === null) isReady = false;
  find('save').hidden = true;
  find('look').hidden = !isKeyed();
  find('backdrops').hidden = !isKeyed();
  find('views').hidden = !isKeyed();
  find('patch-green-text').textContent = isKeyed() ? '綠幕（變透明）' : '背景的顏色';
  find('format').textContent = isKeyed()
    ? '輸出透明背景的 WebM，適合疊在其他畫面上'
    : '關閉時畫面原樣接起來，輸出 MP4';
  showGreen();
  patches.set(frames);
  preview.set(frames, rate, isKeyed());
  const shown = parts.find((part) => part.clip === clip)?.pictures?.at(end);
  if (shown) preview.hold(clip, shown);
}

/** Tells which folders have a green screen. It never turns the switch itself. */
function showGreen() {
  const parts = clips.flatMap((clip) => {
    const picture = chosen(clip)?.[0];
    return picture ? [{ name: clip.name, picture }] : [];
  });
  for (const { picture } of parts) {
    if (!greens.has(picture)) void checkGreen(picture);
  }
  const green = parts.filter(({ picture }) => greens.get(picture)?.green === true);
  const others = parts.filter(({ picture }) => greens.get(picture)?.green === false);
  const isBlocked = isKeyed() && others.length > 0;
  const names = others.map(({ name }) => `「${name}」`).join('');
  let text = '';
  if (isBlocked) text = `${names}的背景不是單純的綠色，不能去背。請關閉去除綠幕，或移除這些資料夾。`;
  else if (!isKeyed() && green.length > 0 && others.length > 0) text = '有些資料夾是綠幕，有些不是。';
  else if (!isKeyed() && green.length > 0) text = '偵測到綠幕。需要透明背景的話，可以開啟去除綠幕。';
  find('green').textContent = text;
  find('green').classList.toggle('problem', isBlocked);
  find('export').disabled = !isReady || isBlocked || isExporting;
}

async function checkGreen(picture) {
  greens.set(picture, null);
  try {
    const { name, size } = picture.file;
    const response = await send('/green', body({ picture: { name, size } }, [picture]));
    if (response.ok) greens.set(picture, await response.json());
    patches.render();
  } catch (error) {
    // making the video checks it again
    console.error(error);
  }
  showGreen();
}

// ---------- making the video ----------

function fileName() {
  // characters that Windows does not allow
  const name = find('name').value.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
  return `${name || '組合影片'}.${kind()}`;
}

function setExporting(value) {
  isExporting = value;
  find('fields').disabled = value;
  find('sheet').inert = value;
  showGreen();
  find('cancel').hidden = !value;
  find('cancel').disabled = false;
  find('progress').hidden = !value;
  find('progress').value = 0;
}

async function showProgress(total) {
  while (isExporting) {
    const count = await fetch('/progress')
      .then((response) => response.json())
      .then((progress) => progress.count)
      .catch(() => null);
    if (!isExporting) return;
    if (count !== null) {
      find('progress').value = count / total;
      find('summary').textContent =
        count < total ? `輸出中… ${count} / ${total} 張` : '快好了，正在存檔…';
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
}

async function exportVideo() {
  const parts = clips.map((clip) => ({ name: clip.name, pictures: chosen(clip) }));
  const pictures = parts.flatMap((part) => part.pictures);
  const request = {
    kind: kind(),
    rate: find('rate').valueAsNumber,
    look: look.values,
    patches: patches.values,
    clips: parts.map((part) => ({
      name: part.name,
      pictures: part.pictures.map(({ file }) => ({ name: file.name, size: file.size })),
    })),
  };
  const save = find('save');
  const summary = find('summary');
  save.hidden = true;
  summary.classList.remove('problem');
  summary.textContent = '準備中…';
  patches.leave();
  preview.pause();
  setExporting(true);
  void showProgress(pictures.length);
  let text;
  let isProblem = false;
  try {
    const response = await send('/export', body(request, pictures));
    const result = await response.json();
    if (response.ok) {
      save.href = result.url;
      save.download = fileName();
      save.hidden = false;
      save.click();
      text = ['完成，影片存到瀏覽器的下載資料夾。', ...result.warnings].join('');
      isProblem = result.warnings.length > 0;
    } else if (result.cancelled) {
      text = '已取消。';
    } else {
      text = result.problem ?? SERVER_GONE;
      isProblem = true;
    }
  } catch (error) {
    console.error(error);
    text = await whyFailed(pictures);
    isProblem = true;
  }
  setExporting(false);
  summary.textContent = text;
  summary.classList.toggle('problem', isProblem);
}

/** The browser does not say whether the program or a file is gone. */
async function whyFailed(pictures) {
  for (const { file } of pictures) {
    try {
      await file.slice(0, 1).arrayBuffer();
    } catch {
      return `讀不到「${file.name}」，檔案可能被移走或改過了。請重新加入資料夾。`;
    }
  }
  return SERVER_GONE;
}

// ---------- events ----------

find('add').addEventListener('click', () => find('folder').click());
find('folder').addEventListener('change', ({ target }) => {
  const files = [...target.files];
  // so that the same folder can be chosen again
  target.value = '';
  void addFolders(foldersOf(files));
});

const hasFiles = (event) => event.dataTransfer?.types.includes('Files');
document.addEventListener('dragover', (event) => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  if (isExporting) event.dataTransfer.dropEffect = 'none';
  else find('drop').hidden = false;
});
document.addEventListener('dragleave', (event) => {
  if (event.relatedTarget === null) find('drop').hidden = true;
});
document.addEventListener('drop', (event) => {
  find('drop').hidden = true;
  if (!hasFiles(event)) return;
  event.preventDefault();
  if (!isExporting) void addFolders(droppedFolders(event.dataTransfer));
});

find('rate').addEventListener('input', () => update());
find('keyed').addEventListener('change', () => update());
form.addEventListener('submit', (event) => {
  event.preventDefault();
  // Enter in a field submits as well
  if (!isExporting && !find('export').disabled) void exportVideo();
});
find('cancel').addEventListener('click', () => {
  find('cancel').disabled = true;
  void send('/cancel').catch(console.error);
});
window.addEventListener('beforeunload', (event) => {
  if (isExporting) event.preventDefault();
});
update();
