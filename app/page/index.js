import { canPick, droppedFolders, foldersOf, pickFolders, readClip } from './folders.js';
import { Patches } from './patches.js';
import { Preview } from './preview.js';
import { LookSettings } from './look.js';
import { Records } from './records.js';
import { SERVER_GONE, body, send } from './server.js';
import { Timeline } from './timeline.js';
import { moveWithWheel } from './wheel.js';

const find = (id) => document.getElementById(id);
/** The tabs, and whether each shows pictures before or after the green screen is removed. */
const TABS = { combine: 'original', patch: 'original', key: 'result', output: 'result' };
const clips = [];
const look = new LookSettings(() => {
  records.changed();
  preview.refresh();
});
const patches = new Patches({
  onChange: () => {
    find('save').hidden = true;
    records.changed();
    preview.refresh();
  },
  showOriginal: () => preview.showOriginal(),
  showResult: () => {
    preview.pause();
    preview.setView('result');
  },
  showPicture: (index) => preview.showIndex(index),
  backgroundOf: (clip) => greens.get(clip && chosen(clip)?.[0])?.color,
  onRender: () => timeline.setPatches(patches.bars),
});
const timeline = new Timeline({
  onSeek: (index) => preview.showIndex(index),
  onMove: (clip, before) => placeBefore(clip, before),
  onPatch: (bar) => {
    openTab(bar.tab);
    bar.select();
  },
  canMove: () => !isExporting,
});
let currentClip;
const preview = new Preview(look, patches, (index, frame) => {
  const clip = frame?.clip;
  timeline.setIndex(index);
  if (clip) showInFolder(clip, clip.pictures.indexOf(frame.picture) + 1);
  if (clip === currentClip) return;
  currentClip = clip;
  for (const other of clips) other.row.classList.toggle('current', other === clip);
  clip?.row.scrollIntoView({ block: 'nearest' });
});
let isExporting = false;
/** Whether the numbers and sizes allow a video. */
let isReady = false;
let hasRate = true;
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

/** Moves the slider of a folder, which counts all its pictures, also those that are not used. */
function showInFolder(clip, number) {
  clip.slider.value = number;
  clip.startHere.title = `把第 ${number} 張設成開頭（快速鍵 I）`;
  clip.endHere.title = `把第 ${number} 張設成結尾（快速鍵 O）`;
}

/** Makes the picture at the slider the first or the last one. */
function cutHere(clip, end) {
  const number = clip.slider.valueAsNumber;
  const { first, last } = clip;
  (end === 0 ? first : last).value = number;
  // The other end gives way when it would be on the wrong side.
  if (end === 0 && !(last.valueAsNumber >= number)) last.value = clip.pictures.length;
  if (end === -1 && !(first.valueAsNumber <= number)) first.value = 1;
  update(clip, end);
}

function addClip({ name, pictures, source }, id = crypto.randomUUID()) {
  const count = pictures.length;
  const clip = {
    // finds the folder again for a record
    id,
    source,
    name,
    pictures,
    first: numberInput(1, count, `${name}：從第幾張`),
    last: numberInput(count, count, `${name}：到第幾張`),
    every: numberInput(1, count, `${name}：每幾張取一張`),
    slider: document.createElement('input'),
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
  Object.assign(clip.slider, { type: 'range', min: 1, max: count, value: 1 });
  clip.slider.setAttribute('aria-label', `${name}：看第幾張`);
  clip.slider.addEventListener('input', () =>
    preview.hold(clip, pictures[clip.slider.valueAsNumber - 1]),
  );
  clip.used = document.createElement('div');
  clip.used.className = 'used';
  const look = document.createElement('div');
  look.className = 'look';
  look.append(clip.used, clip.slider);
  moveWithWheel(look, clip.slider);
  clip.startHere = button('從這張開始', '', () => cutHere(clip, 0));
  clip.endHere = button('到這張結束', '', () => cutHere(clip, -1));
  const cuts = document.createElement('div');
  cuts.className = 'cuts';
  cuts.append(clip.startHere, clip.endHere);
  clip.row.className = 'clip';
  clip.row.append(header, look, cuts, range, clip.note);
  // Shows the picture that is being chosen.
  clip.first.addEventListener('input', () => update(clip, 0));
  clip.last.addEventListener('input', () => update(clip, -1));
  clip.every.addEventListener('input', () => update());
  clips.push(clip);
  find('clips').append(clip.row);
  return clip;
}

function move(clip, by) {
  const from = clips.indexOf(clip);
  placeBefore(clip, clips.filter((other) => other !== clip)[from + by]);
}

/** Moves `clip` in front of another one, or to the end when there is none. */
function placeBefore(clip, other) {
  clips.splice(clips.indexOf(clip), 1);
  clips.splice(other ? clips.indexOf(other) : clips.length, 0, clip);
  find('clips').append(...clips.map(({ row }) => row));
  update();
}

function remove(clip) {
  clips.splice(clips.indexOf(clip), 1);
  clip.row.remove();
  update();
}

async function addFolders(reading) {
  if (records.isWaiting) {
    const folders = await reading.catch(() => []);
    if (records.isWaiting) records.offer(folders ?? []);
    return;
  }
  const problems = [];
  find('add-problem').textContent = '';
  openTab('combine');
  try {
    const folders = await reading;
    if (folders === null) return;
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
    const share = (number) => `${(100 * number) / total}%`;
    each.used.style.left = pictures ? share(each.first.valueAsNumber - 1) : '0';
    each.used.style.right = pictures ? share(total - each.last.valueAsNumber) : '100%';
    if (isWrong) isReady = false;
    each.up.disabled = each === clips[0];
    each.down.disabled = each === clips.at(-1);
  }

  const rate = find('rate').checkValidity() ? find('rate').valueAsNumber : null;
  const frames = parts.flatMap(({ clip: each, pictures }) =>
    (pictures ?? []).map((picture) => ({ clip: each, picture, first: pictures[0] })),
  );
  hasRate = rate !== null;
  const seconds = hasRate ? `，長 ${(frames.length / rate).toFixed(1)} 秒` : '';
  find('summary').textContent = clips.length > 0 ? `共 ${frames.length} 張${seconds}` : '';
  find('save').hidden = true;
  find('look').hidden = !isKeyed();
  find('backdrops').hidden = !isKeyed();
  find('views').hidden = !isKeyed();
  find('patch-green-text').textContent = isKeyed() ? '綠幕（變透明）' : '背景的顏色';
  find('format').textContent = isKeyed()
    ? '輸出透明背景的 WebM，適合疊在其他畫面上'
    : '關閉時畫面原樣接起來，輸出 MP4';
  find('extension').textContent = `.${kind()}`;
  records.changed();
  showGreen();
  timeline.set(frames, rate);
  patches.set(frames, isKeyed());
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
  showReadiness(isBlocked);
}

/** Marks the tabs that need a change, and says in the last one what is missing. */
function showReadiness(isBlocked) {
  const hasWrongClip = clips.length > 0 && !isReady;
  const problems = { combine: hasWrongClip, key: isBlocked, output: !hasRate };
  for (const [name, isWrong] of Object.entries(problems)) {
    find(`tab-${name}`).classList.toggle('wrong', isWrong);
  }
  find('export').disabled = !isReady || !hasRate || isBlocked || isExporting;
  if (isExporting) return;
  let text = isKeyed() ? '會去除綠幕，輸出透明背景的 WebM。' : '會保留背景，輸出 MP4。';
  if (clips.length === 0) text = '還沒有加入資料夾。';
  else if (hasWrongClip) text = '有資料夾的張數或圖片大小不對，請到「組合影片」修改。';
  else if (isBlocked) text = '有資料夾不是綠幕，請到「去背」處理。';
  else if (!hasRate) text = '每秒的張數要在 1 到 60 之間。';
  setStatus(text, hasWrongClip || isBlocked || !hasRate);
}

function setStatus(text, isProblem = false) {
  find('status').textContent = text;
  find('status').classList.toggle('problem', isProblem);
}

// ---------- records ----------

/** What a record keeps of the page. Null when there is nothing worth keeping. */
function readRecord() {
  if (clips.length === 0) return null;
  const numberOf = (input, usual) => (input.checkValidity() ? input.valueAsNumber : usual);
  const rate = numberOf(find('rate'), 24);
  const count = clips.reduce((sum, clip) => sum + (chosen(clip)?.length ?? 0), 0);
  const name = find('name').value.trim();
  return {
    record: {
      name: name || clips.map((clip) => clip.name).join('＋'),
      fileName: name,
      rate,
      keyed: isKeyed(),
      look: look.values,
      count,
      seconds: count / rate,
      clips: clips.map((clip) => ({
        id: clip.id,
        name: clip.name,
        first: numberOf(clip.first, 1),
        last: numberOf(clip.last, clip.pictures.length),
        every: numberOf(clip.every, 1),
        files: clip.pictures.map(({ file }) => file.name),
      })),
      patches: patches.toRecord(clips),
    },
    sources: clips.map(({ id, source }) => [id, source]),
  };
}

/** Shows a record, or an empty page without one. `folders` has null for those left out. */
async function openRecord(record, folders) {
  const problems = [];
  const read = await Promise.all(
    folders.map((folder) =>
      folder && readClip(folder).catch((error) => {
        console.error(error);
        problems.push(`「${folder.name}」裡有讀不到的 PNG，沒有加入。`);
        return null;
      }),
    ),
  );
  for (const { row } of clips.splice(0)) row.remove();
  const opened = read.map((folder, index) => folder && addClip(folder, record.clips[index].id));
  /** Pictures are found by their names, because others may have been added or deleted. */
  const numbers = opened.map(
    (clip) => clip && new Map(clip.pictures.map(({ file }, index) => [file.name, index + 1])),
  );
  const numberIn = (clip, number) => numbers[clip]?.get(record.clips[clip].files[number - 1]);
  opened.forEach((clip, index) => {
    if (clip === null) return;
    const { first, last, every, files } = record.clips[index];
    clip.first.value = numberIn(index, first) ?? 1;
    clip.last.value = numberIn(index, last) ?? clip.pictures.length;
    clip.every.value = Math.min(every, clip.pictures.length);
    const isSame =
      files.length === clip.pictures.length &&
      clip.pictures.every(({ file }, at) => file.name === files[at]);
    if (!isSame) problems.push(`「${clip.name}」裡的圖片和上次不同，請檢查張數、修補和去背。`);
  });
  patches.fromRecord(record?.patches ?? [], opened, numberIn);
  look.values = record?.look ?? {};
  find('keyed').checked = record?.keyed ?? false;
  find('rate').value = record?.rate ?? 24;
  find('name').value = record?.fileName ?? '';
  find('add-problem').textContent = problems.join('');
  openTab('combine');
  update();
  if (clips.length > 0) preview.showIndex(0);
}

const records = new Records({ read: readRecord, open: openRecord });

// ---------- tabs ----------

function openTab(name) {
  document.body.dataset.tab = name;
  for (const other of Object.keys(TABS)) {
    const isOpen = other === name;
    find(`tab-${other}`).setAttribute('aria-selected', String(isOpen));
    find(`tab-${other}`).tabIndex = isOpen ? 0 : -1;
    find(`panel-${other}`).hidden = !isOpen;
  }
  find('making').hidden = name !== 'output';
  patches.openTab(name);
  if (name !== 'combine') preview.leaveUnused();
  // Patches can only be changed in their own tab.
  find('overlay').tabIndex = ['patch', 'key'].includes(name) ? 0 : -1;
  preview.setView(TABS[name]);
}

for (const name of Object.keys(TABS)) {
  find(`tab-${name}`).addEventListener('click', () => openTab(name));
}
find('tabs').addEventListener('keydown', ({ key }) => {
  const by = { ArrowLeft: -1, ArrowRight: 1 }[key];
  if (by === undefined) return;
  const names = Object.keys(TABS);
  const next = names.at((names.indexOf(document.body.dataset.tab) + by) % names.length);
  openTab(next);
  find(`tab-${next}`).focus();
});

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
  find('show-records').disabled = value;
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
      setStatus(count < total ? `輸出中… ${count} / ${total} 張` : '快好了，正在存檔…');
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
  if (find('with-record').checked) request.record = readRecord().record;
  const save = find('save');
  save.hidden = true;
  setStatus('準備中…');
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
  setStatus(text, isProblem);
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

for (const id of ['add', 'choose-again']) {
  find(id).addEventListener('click', () => {
    // Only with the newer way, the browser can find the folder again for a record.
    if (canPick) void addFolders(pickFolders());
    else find('folder').click();
  });
}
find('name').addEventListener('input', () => records.changed());
find('folder').addEventListener('change', ({ target }) => {
  const files = [...target.files];
  // so that the same folder can be chosen again
  target.value = '';
  void addFolders(foldersOf(files));
});

// The browser remembers it for the next video, because it is about what others may see.
const WITHOUT_RECORD = 'without-record';
find('with-record').checked = localStorage.getItem(WITHOUT_RECORD) === null;
find('with-record').addEventListener('change', ({ target }) => {
  if (target.checked) localStorage.removeItem(WITHOUT_RECORD);
  else localStorage.setItem(WITHOUT_RECORD, 'true');
});

const isVideo = ({ type }) => type === 'video/mp4' || type === 'video/webm';
const hasFiles = (event) => event.dataTransfer?.types.includes('Files');
document.addEventListener('dragover', (event) => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  if (isExporting) event.dataTransfer.dropEffect = 'none';
  else {
    const isRecord = [...event.dataTransfer.items].some(isVideo);
    find('drop').textContent = isRecord ? '放開就會打開影片裡的編輯紀錄' : '放開就會加入';
    find('drop').hidden = false;
  }
});
document.addEventListener('dragleave', (event) => {
  if (event.relatedTarget === null) find('drop').hidden = true;
});
document.addEventListener('drop', (event) => {
  find('drop').hidden = true;
  if (!hasFiles(event)) return;
  event.preventDefault();
  if (isExporting) return;
  const video = [...event.dataTransfer.files].find(isVideo);
  if (video) void records.openVideo(video);
  else void addFolders(droppedFolders(event.dataTransfer));
});

for (const id of ['ruler', 'film']) moveWithWheel(find(id), find('position'));
find('rate').addEventListener('input', () => update());
find('keyed').addEventListener('change', () => update());
// Enter in a field would load the page again.
find('form').addEventListener('submit', (event) => event.preventDefault());
find('export').addEventListener('click', () => void exportVideo());
document.addEventListener('keydown', (event) => {
  if (document.querySelector('dialog[open]')) return;
  if (event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
  // Video editors use these keys as well.
  const end = { i: 0, o: -1 }[event.key.toLowerCase()];
  const isTyping = event.target.closest('input[type="text"], select');
  if (end !== undefined && currentClip && !isTyping && !isExporting) {
    if (document.body.dataset.tab === 'combine') cutHere(currentClip, end);
    return;
  }
  // Space already does something on a control. Sliders do not need it, and an open tab neither.
  const isTaken = event.target.closest(
    'input:not([type="range"]), select, button:not([aria-selected="true"]), a',
  );
  if (event.key !== ' ' || isTaken) return;
  event.preventDefault();
  preview.toggle();
});
find('cancel').addEventListener('click', () => {
  find('cancel').disabled = true;
  void send('/cancel').catch(console.error);
});
window.addEventListener('beforeunload', (event) => {
  if (isExporting) event.preventDefault();
});
openTab('combine');
update();
