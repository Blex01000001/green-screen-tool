import { say } from './texts.js';

/** In pixels of the screen. Anything smaller was a click. */
const MIN_DRAG = 5;
/** Seconds between two marks, and how far apart they have to be on the screen. */
const STEPS = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
const MIN_MARK = 48;
const THUMB_HEIGHT = 112;

const find = (id) => document.getElementById(id);

/** Shows the whole video at once: its folders, its patches and the picture in view. */
export class Timeline {
  #onSeek;
  #onMove;
  #onPatch;
  #canMove;
  #tracks = find('tracks');
  #film = find('film');
  #count = 0;
  #rate = null;
  /** The folders in order: `clip`, `start` (counted from 0), `count`, `element`. */
  #blocks = [];

  /** From a picture to the promise of its small version, as an address. */
  #thumbs = new WeakMap();

  /**
   * `onSeek(index)` is called to show a picture, `onMove(clip, before)` to move a folder in
   * front of another one or, without one, to the end, and `onPatch(bar)` after a click on a patch.
   */
  constructor({ onSeek, onMove, onPatch, canMove }) {
    this.#onSeek = onSeek;
    this.#onMove = onMove;
    this.#onPatch = onPatch;
    this.#canMove = canMove;
    new ResizeObserver(() => this.#renderSeconds()).observe(this.#tracks);
  }

  /** All chosen pictures in order, each with its `clip`. */
  set(frames, rate) {
    this.#count = frames.length;
    this.#rate = rate;
    this.#blocks = [];
    frames.forEach(({ clip, first }, start) => {
      if (this.#blocks.at(-1)?.clip === clip) this.#blocks.at(-1).count += 1;
      else this.#blocks.push({ clip, first, start, count: 1 });
    });
    for (const block of this.#blocks) block.element = this.#newBlock(block);
    this.#film.replaceChildren(...this.#blocks.map(({ element }) => element));
    // The slider moves by the width of its thumb with each picture.
    this.#tracks.style.setProperty('--picture', `${100 / Math.max(1, this.#count)}%`);
    this.#renderSeconds();
  }

  /** `index` is -1 while a picture is in view that the video does not use. */
  setIndex(index) {
    find('playhead').hidden = index < 0 || this.#count === 0;
    find('playhead').style.left = this.#percent(index + 0.5);
    for (const { element, start, count } of this.#blocks) {
      element.classList.toggle('current', index >= start && index < start + count);
    }
  }

  setPatches(bars) {
    // Each lane is named after its tab, but only the first one of several.
    find('lane-names').replaceChildren(
      ...bars.map(({ group }, index) => {
        const name = document.createElement('span');
        name.className = 'lane';
        name.textContent = group === bars[index - 1]?.group ? '' : group;
        return name;
      }),
    );
    find('patch-lanes').replaceChildren(
      ...bars.map((bar) => {
        const lane = document.createElement('div');
        lane.className = 'lane';
        for (const [first, last] of bar.parts) {
          const button = document.createElement('button');
          Object.assign(button, { type: 'button', textContent: bar.name, title: bar.name });
          button.setAttribute('aria-pressed', String(bar.isSelected));
          button.style.setProperty('--patch', bar.color);
          button.style.left = this.#percent(first - 1);
          button.style.width = this.#percent(last - first + 1);
          button.addEventListener('click', () => this.#onPatch(bar));
          lane.append(button);
        }
        return lane;
      }),
    );
  }

  #percent(pictures) {
    return `${(pictures / Math.max(1, this.#count)) * 100}%`;
  }

  #renderSeconds() {
    const marks = [];
    if (this.#count > 0 && this.#rate !== null) {
      const total = this.#count / this.#rate;
      const width = this.#tracks.clientWidth;
      const step =
        STEPS.find((seconds) => (seconds / total) * width >= MIN_MARK) ?? Math.ceil(total);
      for (let at = 0; at < total; at += step) {
        const mark = document.createElement('span');
        mark.textContent = say('seconds', at);
        mark.style.left = `${(at / total) * 100}%`;
        // no room for the text at the end
        if (((total - at) / total) * width < MIN_MARK / 1.5) mark.textContent = '';
        marks.push(mark);
      }
    }
    find('seconds').replaceChildren(...marks);
  }

  #newBlock({ clip, first, start, count }) {
    const element = document.createElement('div');
    element.className = 'block';
    element.title = say('folderWithFrames', clip.name, count);
    element.style.left = this.#percent(start);
    element.style.width = this.#percent(count);
    const name = document.createElement('span');
    name.textContent = clip.name;
    element.append(name);
    this.#thumb(first).then((address) => {
      if (address) element.style.backgroundImage = `url(${address})`;
    });
    this.#letMove(element, clip);
    return element;
  }

  #thumb(picture) {
    if (!this.#thumbs.has(picture)) this.#thumbs.set(picture, makeThumb(picture));
    return this.#thumbs.get(picture);
  }

  /** A click shows the picture under the pointer, a drag moves the folder. */
  #letMove(element, clip) {
    let startX = null;
    let isMoving = false;
    let before;
    const stop = () => {
      startX = null;
      isMoving = false;
      element.classList.remove('moving');
      element.style.transform = '';
      find('insertion').hidden = true;
    };
    element.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      startX = event.clientX;
      element.setPointerCapture(event.pointerId);
    });
    element.addEventListener('pointermove', ({ clientX }) => {
      if (startX === null || !this.#canMove()) return;
      if (!isMoving && Math.abs(clientX - startX) < MIN_DRAG) return;
      isMoving = true;
      element.classList.add('moving');
      element.style.transform = `translateX(${clientX - startX}px)`;
      const others = this.#blocks.filter((block) => block.clip !== clip);
      const next = others.find(({ element: other }) => {
        const { left, width } = other.getBoundingClientRect();
        return clientX < left + width / 2;
      });
      before = next?.clip;
      find('insertion').style.left = this.#percent(next?.start ?? this.#count);
      find('insertion').hidden = false;
    });
    element.addEventListener('pointerup', ({ clientX }) => {
      if (startX === null) return;
      const wasMoving = isMoving;
      stop();
      if (wasMoving) {
        this.#onMove(clip, before);
        return;
      }
      const { left, width } = this.#tracks.getBoundingClientRect();
      const index = Math.floor(((clientX - left) / width) * this.#count);
      this.#onSeek(Math.min(this.#count - 1, Math.max(0, index)));
    });
    element.addEventListener('pointercancel', stop);
  }
}

async function makeThumb({ file, width, height }) {
  try {
    const canvas = document.createElement('canvas');
    canvas.height = THUMB_HEIGHT;
    canvas.width = Math.max(1, Math.round((width / height) * THUMB_HEIGHT));
    const bitmap = await createImageBitmap(file);
    const context = canvas.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return canvas.toDataURL();
  } catch (error) {
    console.error(error);
    return null;
  }
}
