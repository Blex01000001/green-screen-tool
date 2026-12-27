const NAMES = { rectangle: '方形', ellipse: '橢圓形' };
/** The sides that each handle moves: x, then y. */
const HANDLES = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
const CURSORS = ['nwse', 'ns', 'nesw', 'ew', 'ew', 'nesw', 'ns', 'nwse'];
/** In pixels of the screen. Anything smaller was a click. */
const MIN_DRAG = 4;
const HANDLE_SIZE = 9;
/** A smaller patch only has handles at its corners, outside of it, so that it can be seen and moved. */
const SMALL_PATCH = 4 * HANDLE_SIZE;

const find = (id) => document.getElementById(id);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const toHex = (color) => `#${color.map((part) => part.toString(16).padStart(2, '0')).join('')}`;
const fromHex = (text) => [1, 3, 5].map((index) => parseInt(text.slice(index, index + 2), 16));

/**
 * Areas at a fixed place that are covered with a color. A patch has a `shape`, a box in
 * shares of the picture, a `color`, or null for that of the background, and `spans`, or null
 * for all pictures. A span has a `clip` and counts its pictures in the whole folder, so
 * that it stays with them when folders are moved or other pictures are chosen.
 */
export class Patches {
  #onChange;
  #showOriginal;
  #showPicture;
  #backgroundOf;
  #onRender;
  #canvas = find('picture');
  #overlay = find('overlay');
  #patches = [];
  #selected = null;
  /** What the next click or drag does: a shape to draw, 'pick' for a color, or null. */
  #mode = null;
  /** Where the pointer went down, the box at that time, and the handle or null. */
  #drag = null;
  #frames = [];
  #index = 0;

  /**
   * `showOriginal()` shows the picture before the green screen is removed, `showPicture(index)`
   * another one, and `backgroundOf(clip)` gives a color or undefined. `onRender()` is called
   * when `bars` may be different.
   */
  constructor({ onChange, showOriginal, showPicture, backgroundOf, onRender }) {
    this.#onChange = onChange;
    this.#showOriginal = showOriginal;
    this.#showPicture = showPicture;
    this.#backgroundOf = backgroundOf;
    this.#onRender = onRender;
    for (const shape of Object.keys(NAMES)) {
      find(`add-${shape}`).addEventListener('click', () =>
        this.#setMode(this.#mode === shape ? null : shape),
      );
    }
    find('pick-color').addEventListener('click', () =>
      this.#setMode(this.#mode === 'pick' ? null : 'pick'),
    );
    for (const id of ['patch-green', 'patch-colored']) {
      find(id).addEventListener('change', () =>
        this.#edit({ color: find('patch-green').checked ? null : fromHex(find('patch-color').value) }),
      );
    }
    find('patch-color').addEventListener('input', ({ target }) =>
      this.#edit({ color: fromHex(target.value) }),
    );
    for (const id of ['patch-always', 'patch-sometimes', 'patch-from', 'patch-to']) {
      find(id).addEventListener('change', () => this.#editSpan());
    }
    this.#overlay.addEventListener('pointerdown', this.#onPointerDown);
    this.#overlay.addEventListener('pointermove', this.#onPointerMove);
    this.#overlay.addEventListener('pointerup', this.#onPointerUp);
    this.#overlay.addEventListener('pointercancel', this.#onPointerUp);
    this.#overlay.addEventListener('keydown', this.#onKeyDown);
    document.addEventListener('keydown', ({ key }) => {
      if (key === 'Escape') this.leave();
    });
    // The handles have the same size on the screen at every zoom.
    new ResizeObserver(() => this.#renderOverlay()).observe(this.#canvas);
  }

  /** All chosen pictures in order, each with its `clip`. */
  set(frames) {
    this.#frames = frames;
    this.render();
  }

  showIndex(index) {
    const isSameClip = this.#frames[index]?.clip === this.#frames[this.#index]?.clip;
    this.#index = index;
    // The list would lose clicks if it was made again for each picture while playing.
    if (isSameClip) this.#renderOverlay();
    else this.render();
  }

  /** What the timeline shows: for each patch its name, color and places in the video. */
  get bars() {
    return this.#patches.map((patch, index) => ({
      name: `${index + 1}. ${NAMES[patch.shape]}`,
      color: this.#colorOf(patch),
      parts: patch.spans === null ? [[1, this.#frames.length]] : this.#numbersOf(patch),
      isSelected: patch === this.#selected,
      select: () => this.#select(patch),
    }));
  }

  /** Stops waiting for a click or a drag on the picture. */
  leave() {
    if (this.#mode !== null) this.#setMode(null);
  }

  /** The patches for one picture, the way the program takes them. */
  at(index) {
    return this.#patches
      .filter((patch) => this.#isUsed(patch, index))
      .map(({ spans, ...patch }) => patch);
  }

  /** The patches for the video. */
  get values() {
    return this.#patches
      .map(({ spans, ...patch }) => ({ ...patch, frames: spans && this.#numbersOf({ spans }) }))
      .filter(({ frames }) => frames === null || frames.length > 0);
  }

  #isUsed({ spans }, index) {
    if (spans === null) return true;
    const frame = this.#frames[index];
    if (frame === undefined) return false;
    const number = frame.clip.pictures.indexOf(frame.picture) + 1;
    return spans.some(
      ({ clip, first, last }) => clip === frame.clip && number >= first && number <= last,
    );
  }

  /** The first and last place in the video of each part that the patch is used for. */
  #numbersOf(patch) {
    const parts = [];
    this.#frames.forEach((_, index) => {
      if (!this.#isUsed(patch, index)) return;
      if (parts.at(-1)?.[1] === index) parts.at(-1)[1] = index + 1;
      else parts.push([index + 1, index + 1]);
    });
    return parts;
  }

  /** The opposite: the pictures from `first` to `last` in the video, by folder. */
  #spansOf(first, last) {
    const spans = new Map();
    for (const { clip, picture } of this.#frames.slice(first - 1, last)) {
      const number = clip.pictures.indexOf(picture) + 1;
      if (spans.has(clip)) spans.get(clip).last = number;
      else spans.set(clip, { clip, first: number, last: number });
    }
    return [...spans.values()];
  }

  #changed() {
    this.render();
    this.#onChange();
  }

  #setMode(mode) {
    this.#mode = mode;
    if (mode !== null) this.#showOriginal();
    this.render();
  }

  /** Changes the selected patch. */
  #edit(changes) {
    if (this.#selected === null) return;
    Object.assign(this.#selected, changes);
    this.#changed();
  }

  #editSpan() {
    if (find('patch-always').checked) return this.#edit({ spans: null });
    const inputs = [find('patch-from'), find('patch-to')];
    if (inputs.some(({ value }) => value === '')) {
      // Chosen for the first time. The picture in view is a start.
      return this.#edit({ spans: this.#spansOf(this.#index + 1, this.#index + 1) });
    }
    if (!inputs.every((input) => input.reportValidity())) return;
    const [first, last] = inputs.map((input) => input.valueAsNumber).sort((a, b) => a - b);
    this.#edit({ spans: this.#spansOf(first, last) });
  }

  #remove(patch) {
    this.#patches = this.#patches.filter((other) => other !== patch);
    if (this.#selected === patch) this.#selected = null;
    this.#mode = null;
    this.#changed();
  }

  #select(patch) {
    this.#selected = patch;
    this.#mode = null;
    this.#showOriginal();
    const [first] = this.#numbersOf(patch);
    if (first !== undefined && !this.#isUsed(patch, this.#index)) this.#showPicture(first[0] - 1);
    this.render();
  }

  render() {
    this.#renderPanel();
    this.#renderOverlay();
    this.#onRender();
  }

  #renderPanel() {
    const selected = this.#selected;
    const isEmpty = this.#frames.length === 0;
    for (const shape of Object.keys(NAMES)) {
      find(`add-${shape}`).disabled = isEmpty;
      find(`add-${shape}`).setAttribute('aria-pressed', String(this.#mode === shape));
    }
    find('pick-color').setAttribute('aria-pressed', String(this.#mode === 'pick'));
    find('patch-hint').textContent =
      this.#mode === 'pick'
        ? '在畫面上點一下要用的顏色，按 Esc 取消。'
        : this.#mode !== null
          ? '在畫面上拖出要蓋住的範圍，按 Esc 取消。'
          : '蓋住固定位置上多餘的東西。原本的圖片不會被改動。';

    find('patch-list').hidden = this.#patches.length === 0;
    find('patch-list').replaceChildren(
      ...this.#patches.map((patch, index) => {
        const label = `${index + 1}. ${NAMES[patch.shape]}`;
        const choose = document.createElement('button');
        choose.type = 'button';
        choose.setAttribute('aria-pressed', String(patch === selected));
        const swatch = document.createElement('span');
        swatch.className = 'swatch';
        swatch.style.background = this.#colorOf(patch);
        choose.append(swatch, `${label}（${this.#describe(patch)}）`);
        choose.addEventListener('click', () => this.#select(patch));
        const remove = document.createElement('button');
        Object.assign(remove, { type: 'button', textContent: '✕', title: '刪除' });
        remove.setAttribute('aria-label', `刪除 ${label}`);
        remove.addEventListener('click', () => this.#remove(patch));
        const row = document.createElement('li');
        row.append(choose, remove);
        return row;
      }),
    );

    find('patch-tools').hidden = selected === null;
    if (selected === null) return;
    const { color, spans } = selected;
    find('patch-green').checked = color === null;
    find('patch-colored').checked = color !== null;
    if (color !== null) find('patch-color').value = toHex(color);
    find('patch-always').checked = spans === null;
    find('patch-sometimes').checked = spans !== null;
    const numbers = this.#numbersOf(selected);
    for (const [id, number] of [['patch-from', numbers[0]?.[0]], ['patch-to', numbers.at(-1)?.[1]]]) {
      const input = find(id);
      input.max = Math.max(1, this.#frames.length);
      input.disabled = spans === null;
      input.value = spans === null ? '' : (number ?? '');
    }
  }

  #describe(patch) {
    if (patch.spans === null) return '全部';
    const parts = this.#numbersOf(patch);
    if (parts.length === 0) return '沒有用到';
    const text = parts.map(([first, last]) => (first === last ? first : `${first}–${last}`));
    return `全片第 ${text.join('、')} 張`;
  }

  #colorOf({ color }) {
    return toHex(color ?? this.#backgroundOf(this.#frames[this.#index]?.clip) ?? [0, 255, 0]);
  }

  #renderOverlay() {
    const { width, height } = this.#canvas;
    this.#overlay.setAttribute('viewBox', `0 0 ${width} ${height}`);
    this.#overlay.classList.toggle('aiming', this.#mode !== null);
    const selected = this.#selected;
    this.#overlay.replaceChildren();
    this.#patches.forEach((patch, index) => {
      const isUsed = this.#isUsed(patch, this.#index);
      if (!isUsed && patch !== selected) return;
      const shape = newShape(patch.shape);
      place(shape, this.#toCanvas(patch));
      shape.dataset.patch = String(index);
      shape.classList.toggle('selected', patch === selected);
      shape.classList.toggle('unused', !isUsed);
      shape.style.fill = isUsed ? this.#colorOf(patch) : 'transparent';
      this.#overlay.append(shape);
    });
    if (selected === null || this.#mode !== null) return;
    const scale = this.#canvas.clientWidth / width || 1;
    const box = this.#toCanvas(selected);
    const size = HANDLE_SIZE / scale;
    const isSmall = Math.min(box.width, box.height) * scale < SMALL_PATCH;
    const outside = isSmall ? size / 2 : 0;
    HANDLES.forEach(([x, y], index) => {
      if (isSmall && (x === 0 || y === 0)) return;
      const handle = newShape('rectangle');
      place(handle, {
        x: box.x + (box.width * (x + 1)) / 2 - size / 2 + x * outside,
        y: box.y + (box.height * (y + 1)) / 2 - size / 2 + y * outside,
        width: size,
        height: size,
      });
      handle.dataset.handle = String(index);
      handle.classList.add('handle');
      handle.style.cursor = `${CURSORS[index]}-resize`;
      this.#overlay.append(handle);
    });
  }

  #toCanvas({ x, y, width, height }) {
    const { width: across, height: down } = this.#canvas;
    return { x: x * across, y: y * down, width: width * across, height: height * down };
  }

  /** The place under the pointer, in shares of the picture. */
  #placeOf({ clientX, clientY }) {
    const shown = this.#canvas.getBoundingClientRect();
    return {
      x: clamp((clientX - shown.left) / shown.width, 0, 1),
      y: clamp((clientY - shown.top) / shown.height, 0, 1),
    };
  }

  #colorAt({ x, y }) {
    const { width, height } = this.#canvas;
    const column = Math.min(width - 1, Math.floor(x * width));
    const row = Math.min(height - 1, Math.floor(y * height));
    return [...this.#canvas.getContext('2d').getImageData(column, row, 1, 1).data.slice(0, 3)];
  }

  #onPointerDown = (event) => {
    if (event.button !== 0) return;
    const { dataset } = event.target;
    const start = this.#placeOf(event);
    if (this.#mode === 'pick') {
      this.#mode = null;
      this.#edit({ color: this.#colorAt(start) });
      return;
    }
    if (this.#mode !== null) {
      this.#drag = { start, box: null, handle: null };
    } else if (dataset.handle !== undefined && this.#selected !== null) {
      this.#drag = { start, box: { ...this.#selected }, handle: HANDLES[dataset.handle] };
    } else if (dataset.patch !== undefined) {
      this.#selected = this.#patches[dataset.patch];
      this.#drag = { start, box: { ...this.#selected }, handle: null };
      this.render();
    } else {
      this.#selected = null;
      this.render();
      return;
    }
    this.#overlay.focus({ preventScroll: true });
    this.#overlay.setPointerCapture(event.pointerId);
  };

  #onPointerMove = (event) => {
    const drag = this.#drag;
    if (drag === null) return;
    const { x, y } = this.#placeOf(event);
    const { start } = drag;
    if (this.#mode !== null) {
      const { width, height } = this.#canvas.getBoundingClientRect();
      const across = Math.abs(x - start.x) * width;
      const down = Math.abs(y - start.y) * height;
      if (across < MIN_DRAG || down < MIN_DRAG) return;
      this.#selected = {
        shape: this.#mode,
        ...between(start.x, start.y, x, y),
        color: null,
        spans: null,
      };
      this.#patches.push(this.#selected);
      this.#mode = null;
      // From here on, the corner under the pointer moves.
      drag.box = { x: start.x, y: start.y, width: 0, height: 0 };
      drag.handle = [1, 1];
      this.render();
      return;
    }
    if (this.#selected === null) return;
    Object.assign(this.#selected, moved(drag, x, y));
    this.#renderOverlay();
  };

  #onPointerUp = () => {
    const drag = this.#drag;
    this.#drag = null;
    if (drag === null || drag.box === null || this.#selected === null) return;
    const isSame = ['x', 'y', 'width', 'height'].every(
      (key) => this.#selected[key] === drag.box[key],
    );
    if (!isSame) this.#changed();
  };

  #onKeyDown = (event) => {
    const patch = this.#selected;
    if (patch === null) return;
    const [x, y] =
      { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key] ??
      [0, 0];
    if (event.key === 'Delete' || event.key === 'Backspace') {
      this.#remove(patch);
    } else if (x !== 0 || y !== 0) {
      const step = event.shiftKey ? 10 : 1;
      this.#edit({
        x: clamp(patch.x + (x * step) / this.#canvas.width, 0, 1 - patch.width),
        y: clamp(patch.y + (y * step) / this.#canvas.height, 0, 1 - patch.height),
      });
    } else return;
    event.preventDefault();
  };
}

/** The box after its handle, or all of it, was moved to `x` and `y`. */
function moved({ start, box, handle }, x, y) {
  if (handle === null) {
    return {
      x: clamp(box.x + x - start.x, 0, 1 - box.width),
      y: clamp(box.y + y - start.y, 0, 1 - box.height),
    };
  }
  const [across, down] = handle;
  const result = between(
    across === -1 ? x : box.x,
    down === -1 ? y : box.y,
    across === 1 ? x : box.x + box.width,
    down === 1 ? y : box.y + box.height,
  );
  // A patch without any area could not be selected any more.
  return {
    ...result,
    width: Math.max(result.width, 0.002),
    height: Math.max(result.height, 0.002),
  };
}

function between(x0, y0, x1, y1) {
  return {
    x: Math.min(x0, x1),
    y: Math.min(y0, y1),
    width: Math.abs(x1 - x0),
    height: Math.abs(y1 - y0),
  };
}

function newShape(shape) {
  const name = shape === 'rectangle' ? 'rect' : 'ellipse';
  return document.createElementNS('http://www.w3.org/2000/svg', name);
}

function place(shape, { x, y, width, height }) {
  const values =
    shape.tagName === 'rect'
      ? { x, y, width, height }
      : { cx: x + width / 2, cy: y + height / 2, rx: width / 2, ry: height / 2 };
  for (const [name, value] of Object.entries(values)) shape.setAttribute(name, String(value));
}
