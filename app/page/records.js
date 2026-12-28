import { readSource } from './folders.js';
import { send } from './server.js';
import { findSource, forgetSource, keepSource } from './sources.js';
import { say } from './texts.js';

/** Milliseconds without a change before the record is saved. */
const CALM = 800;

const find = (id) => document.getElementById(id);
const newId = () => crypto.randomUUID().replaceAll('-', '');

async function ask(path, value = {}, file = '') {
  let response;
  try {
    response = await send(path, new Blob([`${JSON.stringify(value)}\n`, file]));
  } catch (error) {
    console.error(error);
    throw new Error(say('serverGone'));
  }
  const answer = await response.json();
  if (!response.ok) throw new Error(answer.problem ?? say('serverGone'));
  return answer;
}

/**
 * Saves what is chosen on the page while it changes, and opens it again later. The program keeps
 * the records. The pictures are not copied, so opening one has to find their folders again.
 */
export class Records {
  #read;
  #open;
  #id = newId();
  #timer = 0;
  /** What was saved last, to leave out saving the same again. */
  #saved = '';
  #saving = Promise.resolve();
  #kept = new Set();
  #isOpening = false;
  /** The record that waits for its folders: `record`, `folders`, `sources`, `isCopy`. */
  #waiting = null;

  /**
   * `read()` gives the record of what is on the page and its folders by id, or null when there
   * is nothing to save. `open(record, folders)` shows a record, or a new video without one.
   * Folders that are left out are null.
   */
  constructor({ read, open }) {
    this.#read = read;
    this.#open = open;
    find('show-records').addEventListener('click', () => void this.#showList());
    find('close-records').addEventListener('click', () => find('records').close());
    find('open-video').addEventListener('click', () => find('video').click());
    find('video').addEventListener('change', ({ target }) => {
      const [file] = target.files;
      // so that the same video can be chosen again
      target.value = '';
      if (file) void this.openVideo(file);
    });
    find('new-video').addEventListener('click', () => void this.#startNew());
    find('allow-folders').addEventListener('click', () => void this.#allow());
    find('skip-folders').addEventListener('click', () => void this.#finish());
    find('reopen').addEventListener('close', () => (this.#waiting = null));
    find('cancel-reopen').addEventListener('click', () => find('reopen').close());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') void this.#save();
    });
  }

  /** Has to be called after every change. */
  changed() {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.#save(), CALM);
  }

  /** Has to be called when the page has another language. */
  translate() {
    const state = find('saved');
    if (this.#saved === '' || state.textContent === '') return;
    // A problem is told again the next time that saving fails.
    state.textContent = state.classList.contains('problem') ? '' : say('saved');
  }

  #save() {
    clearTimeout(this.#timer);
    // One after the other, so that an older one is never written last.
    this.#saving = this.#saving.then(() => this.#saveNow());
    return this.#saving;
  }

  async #saveNow() {
    const current = this.#isOpening ? null : this.#read();
    if (current === null) return true;
    const record = { id: this.#id, ...current.record };
    const text = JSON.stringify(record);
    if (text === this.#saved) return true;
    const state = find('saved');
    try {
      await ask('/records/save', record);
      this.#saved = text;
      state.textContent = say('saved');
      state.classList.remove('problem');
    } catch (error) {
      state.textContent = say('notSaved', error.message);
      state.classList.add('problem');
      return false;
    }
    for (const [id, source] of current.sources) {
      if (source === null || this.#kept.has(id)) continue;
      this.#kept.add(id);
      // Without it, the folder has to be chosen again.
      await keepSource(id, source).catch(console.error);
    }
    return true;
  }

  /** Shows another record, which is only saved again once something changes. */
  async #show(id, record, folders) {
    this.#isOpening = true;
    this.#id = id;
    find('saved').textContent = '';
    try {
      await this.#open(record, folders);
      this.#saved = JSON.stringify({ id, ...this.#read()?.record });
    } finally {
      this.#isOpening = false;
    }
  }

  // ---------- the list ----------

  async #showList() {
    await this.#save();
    find('records-problem').textContent = '';
    find('record-list').replaceChildren();
    if (!find('records').open) find('records').showModal();
    try {
      const { records } = await ask('/records');
      find('record-list').replaceChildren(...records.map((record) => this.#newRow(record)));
      find('no-records').hidden = records.length > 0;
    } catch (error) {
      find('records-problem').textContent = error.message;
    }
  }

  #newRow({ id, name, saved, folders, count, seconds }) {
    const row = document.createElement('li');
    const text = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = name;
    const details = document.createElement('small');
    const isCurrent = id === this.#id;
    const time = new Intl.DateTimeFormat(say('locale'), { dateStyle: 'medium', timeStyle: 'short' });
    details.textContent = [
      ...(isCurrent ? [say('current')] : []),
      time.format(new Date(saved * 1000)),
      say('foldersOf', folders.length),
      say('framesOf', count),
      say('seconds', seconds.toFixed(1)),
    ].join(say('listSeparator'));
    text.append(title, details);
    text.title = folders.join('\n');
    const open = document.createElement('button');
    Object.assign(open, { type: 'button', textContent: say('open'), disabled: isCurrent });
    open.setAttribute('aria-label', say('openOf', name));
    open.addEventListener('click', () => void this.#load(id));
    const remove = document.createElement('button');
    Object.assign(remove, { type: 'button', textContent: say('delete'), disabled: isCurrent });
    remove.setAttribute('aria-label', say('deleteOf', name));
    remove.addEventListener('click', () => {
      if (remove.dataset.sure) {
        void this.#remove(id);
        return;
      }
      remove.dataset.sure = 'true';
      remove.textContent = say('deleteAgain');
    });
    remove.addEventListener('blur', () => {
      delete remove.dataset.sure;
      remove.textContent = say('delete');
    });
    row.append(text, open, remove);
    return row;
  }

  async #remove(id) {
    try {
      const { record } = await ask('/records/open', { id });
      await ask('/records/delete', { id });
      for (const clip of record.clips) await forgetSource(clip.id).catch(console.error);
      await this.#showList();
    } catch (error) {
      find('records-problem').textContent = error.message;
    }
  }

  async #startNew() {
    if (!(await this.#save())) {
      find('records-problem').textContent = find('saved').textContent;
      return;
    }
    find('records').close();
    await this.#show(newId(), null, []);
  }

  // ---------- opening one ----------

  async #load(id) {
    await this.#openFrom(() => ask('/records/open', { id }), false);
  }

  /** Opens the record inside a video that this page made. */
  async openVideo(file) {
    find('reopen').close();
    if (!find('records').open) await this.#showList();
    find('records-problem').textContent = say('readingVideo');
    // The list may have a newer record of the same video, which has to stay.
    await this.#openFrom(() => ask('/records/read', {}, file), true);
  }

  async #openFrom(ask, isCopy) {
    let record;
    try {
      if (!(await this.#save())) throw new Error(find('saved').textContent);
      ({ record } = await ask());
    } catch (error) {
      find('records-problem').textContent = error.message;
      return;
    }
    const sources = await Promise.all(record.clips.map((clip) => findSource(clip.id)));
    this.#waiting = { record, sources, folders: record.clips.map(() => null), isCopy };
    find('records').close();
    find('reopen-problem').textContent = '';
    await this.#readFolders();
    if (this.#waiting !== null) await this.#allow();
  }

  /** Reads the folders that the browser allows. */
  async #readFolders() {
    const waiting = this.#waiting;
    for (const [index, source] of waiting.sources.entries()) {
      if (!source || waiting.folders[index] !== null) continue;
      try {
        if ((await source.root.queryPermission({ mode: 'read' })) !== 'granted') continue;
        const files = await readSource(source);
        const { name } = waiting.record.clips[index];
        if (files.length > 0) waiting.folders[index] = { name, files, source };
      } catch (error) {
        // moved or deleted
        console.error(error);
      }
      if (waiting.folders[index] === null) waiting.sources[index] = undefined;
    }
    if (this.#waiting !== waiting) return;
    if (waiting.folders.every((folder) => folder !== null)) await this.#finish();
    else this.#showMissing();
  }

  /** Lets the browser ask for the folders. It only does so shortly after a click. */
  async #allow() {
    const waiting = this.#waiting;
    for (const [index, source] of waiting.sources.entries()) {
      if (!source || waiting.folders[index] !== null) continue;
      try {
        const answer = await source.root.requestPermission({ mode: 'read' });
        if (answer !== 'granted') break;
      } catch (error) {
        // The click was too long ago. The button is there for another one.
        console.error(error);
        break;
      }
    }
    if (this.#waiting === waiting) await this.#readFolders();
  }

  get isWaiting() {
    return this.#waiting !== null;
  }

  /** Takes folders that were chosen again, for those of the record with the same names. */
  offer(folders) {
    const { record, folders: found } = this.#waiting;
    let taken = 0;
    for (const folder of folders) {
      const names = new Set(folder.files.map((file) => file.name));
      const index = record.clips.findIndex(
        ({ name, files }, at) =>
          found[at] === null && name === folder.name && files.some((file) => names.has(file)),
      );
      if (index < 0) continue;
      found[index] = folder;
      taken += 1;
    }
    find('reopen-problem').textContent =
      taken === 0 ? say('noMissingFolder') : '';
    if (found.every((folder) => folder !== null)) void this.#finish();
    else this.#showMissing();
  }

  #showMissing() {
    const { record, folders, sources } = this.#waiting;
    find('reopen-name').textContent = say('reopenOf', record.name);
    find('missing').replaceChildren(
      ...record.clips.map(({ name }, index) => {
        const row = document.createElement('li');
        const isFound = folders[index] !== null;
        const state = isFound ? 'found' : sources[index] ? 'needsPermission' : 'chooseAgain';
        row.textContent = say('folderState', name, say(state));
        row.classList.toggle('found', isFound);
        return row;
      }),
    );
    find('allow-folders').hidden = !sources.some((source, index) => source && !folders[index]);
    find('skip-folders').hidden = folders.every((folder) => folder === null);
    if (!find('reopen').open) find('reopen').showModal();
  }

  async #finish() {
    const { record, folders, isCopy } = this.#waiting;
    this.#waiting = null;
    find('reopen').close();
    if (!isCopy && folders.every((folder) => folder !== null)) {
      await this.#show(record.id, record, folders);
      return;
    }
    // The record that is there keeps the folders that were left out, so this becomes another one.
    const clips = record.clips.map((clip) => ({ ...clip, id: newId() }));
    await this.#show(newId(), { ...record, clips }, folders);
  }
}
