import { SERVER_GONE, body, send } from './server.js';

/** The longer side of a picture while it plays, and how many are kept in memory. */
const MAX_SIDE = 1024;
const KEPT = 60;
const AHEAD = 16;
/** Milliseconds without a change before a picture is cut out. */
const CALM = 150;

const find = (id) => document.getElementById(id);

/** Plays the chosen pictures. While it stands still, it can show the finished transparent one. */
export class Preview {
  #look;
  #patches;
  #onClip;
  #canvas = find('picture');
  #frames = [];
  #rate = null;
  #isKeyed = false;
  #index = 0;
  #isPlaying = false;
  /** When the current picture was due. */
  #shownAt = 0;
  /** From picture to its bitmap, or the promise of it. The least recently used come first. */
  #bitmaps = new Map();
  #timer = 0;
  #request = new AbortController();

  constructor(look, patches, onClip) {
    this.#look = look;
    this.#patches = patches;
    this.#onClip = onClip;
    find('play').addEventListener('click', () => (this.#isPlaying ? this.pause() : this.#play()));
    find('position').addEventListener('input', ({ target }) => {
      this.#isPlaying = false;
      this.#show(target.valueAsNumber - 1);
    });
    find('zoom').addEventListener('change', () => this.#resize());
    find('backdrops').addEventListener('change', () => this.#paintBackdrop());
    find('views').addEventListener('change', () => this.refresh());
    requestAnimationFrame(this.#tick);
  }

  set(frames, rate, isKeyed) {
    const current = this.#frames[this.#index];
    this.#frames = frames;
    this.#rate = rate;
    this.#isKeyed = isKeyed;
    this.#paintBackdrop();
    const same = frames.findIndex(
      ({ clip, picture }) => clip === current?.clip && picture === current?.picture,
    );
    const isEmpty = frames.length === 0;
    find('empty').hidden = !isEmpty;
    find('sheet').hidden = isEmpty;
    find('play').disabled = isEmpty;
    find('position').disabled = isEmpty;
    find('position').max = Math.max(1, frames.length);
    if (isEmpty) this.#isPlaying = false;
    this.#show(same >= 0 ? same : Math.max(0, Math.min(this.#index, frames.length - 1)));
  }

  /** Stops at this picture. */
  hold(clip, picture) {
    this.#isPlaying = false;
    this.#show(this.#frames.findIndex((frame) => frame.clip === clip && frame.picture === picture));
  }

  /** Stops at the picture with this place in the video, counted from 0. */
  showIndex(index) {
    this.#isPlaying = false;
    this.#show(index);
  }

  pause() {
    this.showIndex(this.#index);
  }

  /** Shows the picture before the green screen is removed. */
  showOriginal() {
    document.querySelector('[name="view"][value="original"]').checked = true;
    this.pause();
  }

  /** Shows the same picture with new settings. */
  refresh() {
    this.#show(this.#index);
  }

  #play() {
    this.#isPlaying = true;
    this.#shownAt = performance.now();
    this.refresh();
  }

  #show(index) {
    this.#index = index;
    clearTimeout(this.#timer);
    this.#request.abort();
    find('play').textContent = this.#isPlaying ? '暫停' : '播放';
    const frame = this.#frames[index];
    find('position').value = index + 1;
    find('position-text').textContent = frame ? `第 ${index + 1} / ${this.#frames.length} 張` : '';
    find('stage').classList.toggle('playing', this.#isPlaying);
    this.#patches.showIndex(index);
    this.#onClip(frame?.clip);
    if (!frame) {
      this.#describe('');
      return;
    }
    const isResult = document.querySelector('[name="view"]:checked').value === 'result';
    this.#describe(this.#isKeyed && isResult ? '（播放時顯示原圖，暫停時顯示去背結果）' : '');
    const bitmap = this.#bitmap(frame.picture);
    if (bitmap instanceof ImageBitmap) {
      this.#draw(frame, bitmap);
    } else {
      bitmap.then((loaded) => {
        // a keyed picture may be there already
        const isCurrent = this.#frames[this.#index] === frame;
        if (isCurrent && loaded && this.#canvas.dataset.keyed !== String(index)) {
          this.#draw(frame, loaded);
        }
      });
    }
    this.#canvas.dataset.keyed = '';
    // The program covers the areas in the finished picture.
    find('overlay').style.visibility = '';
    if (this.#isKeyed && isResult && !this.#isPlaying) {
      this.#timer = setTimeout(() => this.#showKeyed(frame, index), CALM);
    }
  }

  #describe(text, isProblem = false) {
    const frame = this.#frames[this.#index];
    const element = find('picture-name');
    element.classList.toggle('problem', isProblem);
    element.textContent = frame ? `${frame.clip.name} / ${frame.picture.file.name} ${text}` : text;
  }

  #draw({ picture: { width, height } }, image) {
    // Keeps the size of the picture, so that the zoom does not depend on the bitmap.
    if (this.#canvas.width !== width || this.#canvas.height !== height) {
      this.#canvas.width = width;
      this.#canvas.height = height;
      this.#canvas.style.setProperty('--ratio', width / height);
      this.#resize();
    }
    const context = this.#canvas.getContext('2d');
    context.clearRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
  }

  async #showKeyed(frame, index) {
    this.#request = new AbortController();
    const { signal } = this.#request;
    this.#describe('去背中…');
    try {
      const pictures = [frame.first, frame.picture];
      const request = {
        name: frame.clip.name,
        look: this.#look.values,
        patches: this.#patches.at(index),
        pictures: pictures.map(({ file }) => ({ name: file.name, size: file.size })),
      };
      const response = await send('/preview', body(request, pictures), signal);
      if (!response.ok) {
        const { problem } = await response.json();
        if (!signal.aborted) this.#describe(problem ?? SERVER_GONE, true);
        return;
      }
      const image = await createImageBitmap(await response.blob());
      if (!signal.aborted) {
        this.#canvas.dataset.keyed = String(index);
        find('overlay').style.visibility = 'hidden';
        this.#draw(frame, image);
        this.#describe('去背結果');
      }
      image.close();
    } catch (error) {
      if (signal.aborted) return;
      console.error(error);
      this.#describe(SERVER_GONE, true);
    }
  }

  #paintBackdrop() {
    const color = this.#isKeyed && document.querySelector('[name="backdrop"]:checked').value;
    this.#canvas.style.background = color || '';
    for (const input of document.querySelectorAll('[name="backdrop"]')) {
      if (input.value) input.style.background = input.value;
    }
  }

  #resize() {
    const zoom = find('zoom').value;
    find('stage').classList.toggle('fitted', zoom === '');
    this.#canvas.style.width = zoom && `${this.#canvas.width * zoom}px`;
  }

  /** The bitmap when it is loaded, or else the promise of it, which gives null after an error. */
  #bitmap(picture) {
    const known = this.#bitmaps.get(picture);
    const bitmap = known === undefined ? this.#load(picture) : known;
    this.#bitmaps.delete(picture);
    this.#bitmaps.set(picture, bitmap);
    for (const [old, value] of this.#bitmaps) {
      if (this.#bitmaps.size <= KEPT) break;
      // one that is still loading closes itself
      if (value instanceof ImageBitmap) value.close();
      this.#bitmaps.delete(old);
    }
    return bitmap ?? Promise.resolve(null);
  }

  async #load(picture) {
    const { file, width, height } = picture;
    const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
    let bitmap = null;
    try {
      bitmap = await createImageBitmap(file, {
        resizeWidth: Math.max(1, Math.round(width * scale)),
        resizeHeight: Math.max(1, Math.round(height * scale)),
        resizeQuality: 'medium',
      });
    } catch (error) {
      console.error(error);
    }
    if (this.#bitmaps.has(picture)) this.#bitmaps.set(picture, bitmap);
    else bitmap?.close();
    return bitmap;
  }

  #tick = (now) => {
    requestAnimationFrame(this.#tick);
    if (!this.#isPlaying || this.#rate === null) return;
    const count = this.#frames.length;
    for (let step = 1; step <= Math.min(AHEAD, count - 1); step++) {
      this.#bitmap(this.#frames[(this.#index + step) % count].picture);
    }
    const step = 1000 / this.#rate;
    if (now - this.#shownAt < step) return;
    const next = (this.#index + 1) % count;
    // Waits for pictures that are still loading.
    if (this.#bitmaps.get(this.#frames[next].picture) instanceof Promise) return;
    // Keeps the pace, but does not catch up after a long wait.
    this.#shownAt = Math.max(this.#shownAt + step, now - step);
    this.#show(next);
  };
}
