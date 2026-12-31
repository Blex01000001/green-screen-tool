import { body, send } from './server.js';
import { say } from './texts.js';

/** The longer side of a picture while it plays, and how many are kept in memory. */
const MAX_SIDE = 1024;
const KEPT = 60;
const AHEAD = 16;
/** Milliseconds without a change before a picture is cut out. */
const CALM = 150;
const MAX_ZOOM = 16;
/** How much one notch of the wheel makes the picture larger. */
const ZOOM_STEP = 1.25;

const find = (id) => document.getElementById(id);

/** Plays the chosen pictures. While it stands still, it can show the finished transparent one. */
export class Preview {
  #look;
  #patches;
  #fades;
  #onFrame;
  #canvas = find('picture');
  #frames = [];
  #rate = null;
  #isKeyed = false;
  #index = 0;
  /** A picture that is looked at although the video does not use it, or null. */
  #unused = null;
  #isPlaying = false;
  /** When the current picture was due. */
  #shownAt = 0;
  /** From picture to its bitmap, or the promise of it. The least recently used come first. */
  #bitmaps = new Map();
  #timer = 0;
  /** Pixels on the screen for one of the picture. Null while it fits the window. */
  #zoom = null;
  #request = new AbortController();
  /** What the program finished and the canvas shows: `picture`, `isKeyed`. Null for a plain picture. */
  #finished = null;

  constructor(look, patches, fades, onFrame) {
    this.#look = look;
    this.#patches = patches;
    this.#fades = fades;
    this.#onFrame = onFrame;
    find('play').addEventListener('click', () => this.toggle());
    find('position').addEventListener('input', ({ target }) => {
      this.showIndex(target.valueAsNumber - 1);
    });
    find('earlier').addEventListener('click', () => this.#step(-1));
    find('later').addEventListener('click', () => this.#step(1));
    find('zoom').addEventListener('change', ({ target }) => {
      const { left, top, width, height } = find('stage').getBoundingClientRect();
      this.#zoomTo(Number(target.value) || null, left + width / 2, top + height / 2);
    });
    find('stage').addEventListener('wheel', (event) => this.#onWheel(event), { passive: false });
    this.#letPan(find('stage'));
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
    for (const id of ['play', 'earlier', 'later', 'position']) find(id).disabled = isEmpty;
    find('position').max = Math.max(1, frames.length);
    if (isEmpty) this.#isPlaying = false;
    this.#show(same >= 0 ? same : Math.max(0, Math.min(this.#index, frames.length - 1)));
  }

  /** Stops at this picture of a folder, also when the video does not use it. */
  hold(clip, picture) {
    const index = this.#frames.findIndex(
      (frame) => frame.clip === clip && frame.picture === picture,
    );
    if (index >= 0) {
      this.showIndex(index);
      return;
    }
    this.#isPlaying = false;
    this.#unused = { clip, picture };
    this.#showCurrent();
  }

  /** Goes back to the video from a picture that it does not use. */
  leaveUnused() {
    if (this.#unused !== null) this.refresh();
  }

  /** Stops at the picture with this place in the video, counted from 0. */
  showIndex(index) {
    this.#isPlaying = false;
    this.#show(index);
  }

  pause() {
    this.showIndex(this.#index);
  }

  /** Plays from the first picture of this folder. A single picture just stays in view. */
  playFrom(clip) {
    const index = this.#frames.findIndex((frame) => frame.clip === clip);
    if (index < 0) return;
    this.showIndex(index);
    if (this.#frames.length > 1) this.#play();
  }

  /** Plays or stops. */
  toggle() {
    if (this.#frames.length === 0) return;
    if (this.#isPlaying) this.pause();
    else this.#play();
  }

  #step(by) {
    // From an unused picture, it goes back to the video.
    const index = this.#unused === null ? this.#index + by : this.#index;
    if (index >= 0 && index < this.#frames.length) this.showIndex(index);
    else this.pause();
  }

  /** Shows the picture before the green screen is removed. */
  showOriginal() {
    this.setView('original');
    this.pause();
  }

  /** Shows pictures as they are ('original') or without their green screen ('result'). */
  setView(view) {
    const input = document.querySelector(`[name="view"][value="${view}"]`);
    if (input.checked) return;
    input.checked = true;
    this.refresh();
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

  get #current() {
    return this.#unused ?? this.#frames[this.#index];
  }

  #show(index) {
    this.#index = index;
    this.#unused = null;
    this.#showCurrent();
  }

  #showCurrent() {
    clearTimeout(this.#timer);
    this.#request.abort();
    const isUnused = this.#unused !== null;
    // No picture of the video is in view while an unused one is.
    const index = isUnused ? -1 : this.#index;
    find('play').textContent = say(this.#isPlaying ? 'pause' : 'play');
    const frame = this.#current;
    find('stage').parentElement.classList.toggle('unused', isUnused);
    if (!isUnused) find('position').value = index + 1;
    // The number in the folder comes first, because that is what its first and last picture are.
    const number = frame && frame.clip.pictures.indexOf(frame.picture) + 1;
    find('position-text').textContent = frame
      ? say('frameInFolder', frame.clip.name, number, frame.clip.pictures.length)
      : '';
    find('total-text').textContent = !frame
      ? ''
      : isUnused
        ? say('unusedFrame')
        : say('frameInVideo', index + 1, this.#frames.length);
    find('stage').classList.toggle('playing', this.#isPlaying);
    this.#patches.showIndex(index);
    this.#onFrame(index, frame);
    if (!frame) {
      this.#describe('');
      return;
    }
    const isResult = document.querySelector('[name="view"]:checked').value === 'result';
    this.#describe(this.#isKeyed && isResult && !isUnused ? say('playsOriginal') : '');
    const needsProgram = this.#isKeyed ? isResult : this.#patches.needsProgram(index);
    const isFinished = needsProgram && !this.#isPlaying && !isUnused;
    // The finished picture stays until the new one is there. Otherwise it would flash.
    const isSame =
      this.#finished?.picture === frame.picture && this.#finished.isKeyed === this.#isKeyed;
    if (!isFinished || !isSame) this.#showPlain(frame);
    if (isFinished) this.#timer = setTimeout(() => this.#showFinished(frame, index), CALM);
  }

  #showPlain(frame) {
    this.#finished = null;
    this.#patches.setResult(false);
    const bitmap = this.#bitmap(frame.picture);
    if (bitmap instanceof ImageBitmap) {
      this.#draw(frame, bitmap);
      return;
    }
    bitmap.then((loaded) => {
      // a finished picture may be there already
      if (this.#current === frame && loaded && this.#finished === null) this.#draw(frame, loaded);
    });
  }

  #describe(text, isProblem = false) {
    const frame = this.#current;
    const element = find('picture-name');
    element.classList.toggle('problem', isProblem);
    element.textContent = frame ? `${frame.picture.file.name} ${text}` : text;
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

  /** Lets the program remove the green screen, or only do what the page cannot. */
  async #showFinished(frame, index) {
    this.#request = new AbortController();
    const { signal } = this.#request;
    const isKeyed = this.#isKeyed;
    this.#describe(say(isKeyed ? 'keying' : 'clearing'));
    try {
      const pictures = [frame.first, frame.picture];
      const request = {
        name: frame.clip.name,
        keyed: isKeyed,
        look: this.#look.values,
        patches: this.#patches.at(index),
        pictures: pictures.map(({ file }) => ({ name: file.name, size: file.size })),
      };
      const fading = isKeyed ? this.#fades.at(index) : null;
      if (fading?.listed.length > 0) {
        request.fades = fading.listed;
        request.allPatches = this.#patches.values;
        pictures.push(...fading.pictures);
      }
      const response = await send('/preview', body(request, pictures), signal);
      if (!response.ok) {
        const { problem } = await response.json();
        if (signal.aborted) return;
        this.#showPlain(frame);
        this.#describe(problem ?? say('serverGone'), true);
        return;
      }
      const image = await createImageBitmap(await response.blob());
      if (!signal.aborted) {
        this.#finished = { picture: frame.picture, isKeyed };
        // The areas are covered in it already, but without a green screen they can still be moved.
        this.#patches.setResult(isKeyed);
        this.#patches.showChanges();
        this.#draw(frame, image);
        this.#describe(say(isKeyed ? 'result' : 'cleared'));
      }
      image.close();
    } catch (error) {
      if (signal.aborted) return;
      console.error(error);
      this.#showPlain(frame);
      this.#describe(say('serverGone'), true);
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
    const zoom = this.#zoom;
    find('stage').classList.toggle('fitted', zoom === null);
    // Single pixels can be told apart.
    this.#canvas.classList.toggle('enlarged', zoom !== null && zoom >= 2);
    this.#canvas.style.width = zoom === null ? '' : `${this.#canvas.width * zoom}px`;
    const isListed = [...find('zoom').options].some(
      (option) => option.id !== 'other-zoom' && option.value === String(zoom ?? ''),
    );
    const other = find('other-zoom');
    other.value = isListed ? 'other' : String(zoom);
    other.textContent = isListed ? '' : `${Math.round(zoom * 100)}%`;
    find('zoom').value = String(zoom ?? '');
  }

  /** Changes the size, and keeps the part of the picture at this place of the window there. */
  #zoomTo(zoom, x, y) {
    const before = this.#canvas.getBoundingClientRect();
    const across = (x - before.left) / before.width;
    const down = (y - before.top) / before.height;
    this.#zoom = zoom;
    this.#resize();
    const after = this.#canvas.getBoundingClientRect();
    find('stage').scrollLeft += after.left + across * after.width - x;
    find('stage').scrollTop += after.top + down * after.height - y;
  }

  #onWheel(event) {
    if (this.#frames.length === 0) return;
    // Otherwise the browser would make the whole page larger with Ctrl.
    event.preventDefault();
    if (event.deltaY === 0) return;
    const isPixels = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL;
    // Touchpads send many small moves.
    const notches = Math.max(-1, Math.min(1, isPixels ? event.deltaY / 100 : event.deltaY));
    const { clientWidth, clientHeight } = find('stage');
    const { width, height } = this.#canvas;
    const fitted = Math.min(clientWidth / width, clientHeight / height);
    const current = this.#canvas.clientWidth / width;
    const zoom = Math.min(MAX_ZOOM, current * ZOOM_STEP ** -notches);
    this.#zoomTo(zoom <= fitted ? null : zoom, event.clientX, event.clientY);
  }

  /** Dragging moves the view, also with the middle button while something else is done. */
  #letPan(stage) {
    let last = null;
    stage.addEventListener('pointerdown', (event) => {
      if (this.#zoom === null || (event.button !== 0 && event.button !== 1)) return;
      // Not for the scroll bars
      if (event.target === stage && event.offsetX > stage.clientWidth) return;
      if (event.target === stage && event.offsetY > stage.clientHeight) return;
      last = event;
      stage.setPointerCapture(event.pointerId);
      stage.classList.add('panning');
    });
    stage.addEventListener('pointermove', (event) => {
      if (last === null) return;
      stage.scrollLeft -= event.clientX - last.clientX;
      stage.scrollTop -= event.clientY - last.clientY;
      last = event;
    });
    const stop = () => {
      last = null;
      stage.classList.remove('panning');
    };
    stage.addEventListener('pointerup', stop);
    stage.addEventListener('pointercancel', stop);
    // The middle button would scroll by itself.
    stage.addEventListener('mousedown', (event) => {
      if (event.button === 1) event.preventDefault();
    });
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
