import { SERVER_GONE, body, send } from './server.js';

const AREAS = ['rectangle', 'ellipse'];
const NAMES = { rectangle: '方形', ellipse: '橢圓形', spot: '小塊', brush: '筆刷' };
/** The sides that each handle moves: x, then y. */
const HANDLES = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
const CURSORS = ['nwse', 'ns', 'nesw', 'ew', 'ew', 'nesw', 'ns', 'nwse'];
/** In pixels of the screen. Anything smaller was a click. */
const MIN_DRAG = 4;
const HANDLE_SIZE = 9;
/** A smaller patch only has handles at its corners, outside of it, so that it can be seen and moved. */
const SMALL_PATCH = 4 * HANDLE_SIZE;
/** The ring around a spot, which must not hide it. */
const RING_RADIUS = 14;
/** Places of a stroke that are closer to each other are left out: on the screen, in the picture. */
const STROKE_STEP = 1.5;
const FINE_STEP = 0.5;
/** How far the colors of a spot may be from the one that was clicked, unless it is changed. */
const USUAL_TOLERANCE = 70;

/** The buttons that wait for something on the picture, and what for. */
const MODES = {
  'add-rectangle': 'rectangle',
  'add-ellipse': 'ellipse',
  'add-spot': 'spot',
  'spot-more': 'more',
  'add-brush': 'brush',
  'erase-brush': 'eraser',
  'pick-color': 'pick',
};
const BRUSHES = ['brush', 'eraser'];
/** In pixels of the screen. The ring of a smaller brush is hard to see, so the cursor stays. */
const MIN_RING = 8;
/**
 * What the slider of the brush goes through, in percent of the width of the picture. The first
 * one is a single pixel in most pictures, and small ones are close to each other.
 */
const BRUSH_SIZES = [
  0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5, 0.6, 0.8, 1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10,
];
/** The ones that are about leftovers, which are easier to see without the background. */
const LEFTOVER_MODES = ['spot', 'more', ...BRUSHES];
/** The elements for each kind of patch. */
const PANELS = {
  area: { tab: 'patch', group: '修補', hint: 'patch-hint', list: 'patch-list', tools: 'area-tools' },
  leftover: {
    tab: 'key',
    group: '去背',
    hint: 'leftover-hint',
    list: 'leftover-list',
    tools: 'leftover-tools',
  },
};
const AREA_HINT = '蓋住固定位置上多餘的東西。原本的圖片不會被改動。';
const KEYED_HINT = '手臂和身體之間的白塊之類，先用點選清除，前後的張會一起清掉。抓不準的地方再用筆刷一張一張塗。';
const UNKEYED_HINT = '沒有開啟去除綠幕時，點到和塗到的地方會變成背景的顏色。';
const HINTS = {
  rectangle: '在畫面上拖出要蓋住的範圍，按 Esc 取消。',
  ellipse: '在畫面上拖出要蓋住的範圍，按 Esc 取消。',
  spot: '點一下沒去掉的小塊，前後的張會一起找。按 Esc 取消。',
  more: '換到漏掉的張，再點一下同一塊。按 Esc 取消。',
  brush: '在畫面上拖曳，塗掉不要的地方。只影響這一張，按 Esc 結束。放大後按住滑鼠中鍵可以移動畫面。',
  eraser: '在塗過頭的地方拖曳，把畫面擦回來。只影響這一張，按 Esc 結束。放大後按住滑鼠中鍵可以移動畫面。',
  pick: '在畫面上點一下要用的顏色，按 Esc 取消。',
};

const find = (id) => document.getElementById(id);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const toHex = (color) => `#${color.map((part) => part.toString(16).padStart(2, '0')).join('')}`;
const fromHex = (text) => [1, 3, 5].map((index) => parseInt(text.slice(index, index + 2), 16));

/**
 * Areas at a fixed place that are covered with a color. A patch has a `shape`, a box in
 * shares of the picture, a `color`, or null for that of the background, and `spans`, or null
 * for all pictures. A span has a `clip` and counts its pictures in the whole folder, so
 * that it stays with them when folders are moved or other pictures are chosen.
 *
 * A spot is a small area of one color that moves. It has a `target` color, a `tolerance`,
 * and `points`: from each picture where it is cleared to a place inside it, `[x, y]`.
 *
 * A brush is what was painted by hand. It has `strokes` in the order they were drawn, each for
 * one `picture`, with a `size` in shares of its width, `erase`, which takes away what the
 * strokes before it cover, and `points`, `[x, y]` as well. A single one is a dot.
 */
export class Patches {
  #onChange;
  #showOriginal;
  #showResult;
  #showPicture;
  #backgroundOf;
  #onRender;
  #canvas = find('picture');
  #overlay = find('overlay');
  #patches = [];
  #selected = null;
  /**
   * What the next click or drag does: an area to draw, 'pick' for a color, 'spot' for a new
   * spot, 'more' for pictures that the selected spot lacks, 'brush' or 'eraser' to paint until
   * something else is chosen, or null.
   */
  #mode = null;
  /** Where the pointer went down, the box at that time, and the handle or null. */
  #drag = null;
  #frames = [];
  #index = 0;
  /** Whether the picture in view has no background any more, so that nothing has to be drawn. */
  #isResult = false;
  /** Whether the green screen is removed from the video. */
  #isKeyed = false;
  #isSearching = false;
  /** The stroke that is being drawn. */
  #stroke = null;
  /** Strokes that the finished picture does not show yet. */
  #fresh = [];
  /** Where the pointer is while painting, in shares of the picture. */
  #pointer = null;
  /** Tells what came of the last search. Empty when there is nothing to tell. */
  #note = '';

  /**
   * `showOriginal()` shows the picture before the green screen is removed, `showResult()` the
   * one after it, `showPicture(index)` another one, and `backgroundOf(clip)` gives a color or
   * undefined. `onRender()` is called when `bars` may be different.
   */
  constructor({ onChange, showOriginal, showResult, showPicture, backgroundOf, onRender }) {
    this.#onChange = onChange;
    this.#showOriginal = showOriginal;
    this.#showResult = showResult;
    this.#showPicture = showPicture;
    this.#backgroundOf = backgroundOf;
    this.#onRender = onRender;
    for (const [id, mode] of Object.entries(MODES)) {
      find(id).addEventListener('click', () => {
        if (BRUSHES.includes(mode)) this.#takeBrush(mode);
        this.#setMode(this.#mode === mode ? null : mode);
      });
    }
    find('spot-drop').addEventListener('click', () => this.#keepPoints((isHere) => !isHere));
    find('spot-only').addEventListener('click', () => this.#keepPoints((isHere) => isHere));
    find('brush-undo').addEventListener('click', () => this.#undoStroke());
    find('brush-size').addEventListener('input', () => this.#renderFrameTools());
    find('spot-tolerance').addEventListener('input', () => this.#showTolerance());
    find('spot-tolerance').addEventListener('change', () => void this.#changeTolerance());
    for (const id of ['patch-green', 'patch-colored']) {
      find(id).addEventListener('change', () =>
        this.#edit({ color: find('patch-green').checked ? null : fromHex(find('patch-color').value) }),
      );
    }
    find('patch-color').addEventListener('input', ({ target }) =>
      this.#edit({ color: fromHex(target.value) }),
    );
    for (const id of ['patch-always', 'patch-sometimes', 'patch-from', 'patch-to']) {
      find(id).addEventListener('change', () => this.#editSpan(id));
    }
    this.#overlay.addEventListener('pointerdown', this.#onPointerDown);
    this.#overlay.addEventListener('pointermove', this.#onPointerMove);
    this.#overlay.addEventListener('pointerup', this.#onPointerUp);
    this.#overlay.addEventListener('pointercancel', this.#onPointerUp);
    this.#overlay.addEventListener('pointerleave', () => {
      this.#pointer = null;
      if (this.#isPainting) this.#renderOverlay();
    });
    this.#overlay.addEventListener('keydown', this.#onKeyDown);
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') this.leave();
      const isUndo = (event.ctrlKey || event.metaKey) && !event.shiftKey && event.key === 'z';
      if (!isUndo || !this.#isPainting) return;
      event.preventDefault();
      this.#undoStroke();
    });
    // The handles have the same size on the screen at every zoom.
    new ResizeObserver(() => this.#renderOverlay()).observe(this.#canvas);
  }

  /** All chosen pictures in order, each with its `clip`, and whether the green screen is removed. */
  set(frames, isKeyed) {
    this.#frames = frames;
    this.#isKeyed = isKeyed;
    this.render();
  }

  showIndex(index) {
    const isSameClip = this.#frames[index]?.clip === this.#frames[this.#index]?.clip;
    if (index !== this.#index) {
      this.#stroke = null;
      this.#fresh = [];
    }
    this.#index = index;
    // The list would lose clicks if it was made again for each picture while playing.
    if (isSameClip) {
      this.#renderFrameTools();
      this.#renderOverlay();
    } else this.render();
  }

  /** Has to be called when the picture in view changes between with and without background. */
  setResult(isResult) {
    this.#isResult = isResult;
    this.#renderOverlay();
  }

  /** Has to be called when the picture in view shows all changes. */
  showChanges() {
    this.#fresh = [];
    this.#renderOverlay();
  }

  /** What a record keeps. Folders are numbers in `clips`, and pictures numbers in their folder. */
  toRecord(clips) {
    const places = new Map(
      clips.flatMap(({ pictures }, clip) =>
        pictures.map((picture, index) => [picture, [clip, index + 1]]),
      ),
    );
    return this.#patches.map(({ spans, points, strokes, ...patch }) => {
      if (patch.shape === 'brush') {
        const listed = strokes.filter(({ picture }) => places.has(picture));
        return {
          ...patch,
          strokes: listed.map(({ picture, ...stroke }) => {
            const [clip, number] = places.get(picture);
            return { clip, number, ...stroke };
          }),
        };
      }
      if (patch.shape === 'spot') {
        const listed = [...points].filter(([picture]) => places.has(picture));
        return { ...patch, points: listed.map(([picture, at]) => [...places.get(picture), ...at]) };
      }
      const known = spans?.filter(({ clip }) => clips.includes(clip));
      return {
        ...patch,
        spans: known?.map((span) => ({ ...span, clip: clips.indexOf(span.clip) })) ?? null,
      };
    });
  }

  /**
   * The opposite. `clips` has null for folders that were left out, and `numberIn(clip, number)`
   * gives the present number of a picture, or undefined when it is gone.
   */
  fromRecord(patches, clips, numberIn) {
    this.#selected = null;
    this.#mode = null;
    this.#note = '';
    this.#patches = patches
      .map(({ spans, points, strokes, ...patch }) => {
        if (patch.shape === 'brush') {
          const listed = strokes.flatMap(({ clip, number, ...stroke }) => {
            const picture = clips[clip]?.pictures[numberIn(clip, number) - 1];
            return picture ? [{ picture, ...stroke }] : [];
          });
          return { ...patch, strokes: listed };
        }
        if (patch.shape === 'spot') {
          const listed = points.flatMap(([clip, number, ...at]) => {
            const picture = clips[clip]?.pictures[numberIn(clip, number) - 1];
            return picture ? [[picture, at]] : [];
          });
          return { ...patch, points: new Map(listed) };
        }
        const known = spans?.filter(({ clip }) => clips[clip]);
        return {
          ...patch,
          spans:
            known?.map(({ clip, first, last }) => ({
              clip: clips[clip],
              first: numberIn(clip, first) ?? 1,
              last: numberIn(clip, last) ?? clips[clip].pictures.length,
            })) ?? null,
        };
      })
      // Those that were only used in folders that are gone
      .filter(({ spans, points, strokes }) => (points?.size ?? (strokes ?? spans)?.length) !== 0);
  }

  /** Whether something is cleared in this picture that only the program can show as it will be. */
  needsProgram(index) {
    return this.#patches.some((patch) => !isArea(patch) && this.#isUsed(patch, index));
  }

  /** What the timeline shows: for each patch its name, color and places in the video. */
  get bars() {
    return Object.keys(PANELS).flatMap((kind) => this.#barsOf(kind));
  }

  #barsOf(kind) {
    const { tab, group } = PANELS[kind];
    return this.#listed(kind).map((patch, index) => ({
      name: `${index + 1}. ${NAMES[patch.shape]}`,
      tab,
      group,
      color: this.#colorOf(patch),
      parts: patch.spans === null ? [[1, this.#frames.length]] : this.#numbersOf(patch),
      isSelected: patch === this.#selected,
      select: () => this.#select(patch),
    }));
  }

  #listed(kind) {
    return this.#patches.filter((patch) => kindOf(patch) === kind);
  }

  /** Has to be called when another tab opens. Only patches of this tab can stay selected. */
  openTab(name) {
    this.leave();
    const kind = Object.keys(PANELS).find((each) => PANELS[each].tab === name);
    if (kind === undefined || this.#selected === null || kindOf(this.#selected) === kind) return;
    this.#selected = null;
    this.#note = '';
    this.render();
  }

  /** Stops waiting for a click or a drag on the picture. */
  leave() {
    if (this.#mode !== null) this.#setMode(null);
  }

  /** The patches for one picture, the way the program takes them. */
  at(index) {
    return this.#patches
      .filter((patch) => this.#isUsed(patch, index))
      .map(({ spans, ...patch }) => {
        const { picture } = this.#frames[index];
        if (patch.shape === 'spot') return { ...patch, points: [[1, ...patch.points.get(picture)]] };
        if (patch.shape === 'brush') return { ...patch, strokes: strokesIn(patch, picture, 1) };
        return patch;
      });
  }

  /** The patches for the video. */
  get values() {
    return this.#patches
      .filter((patch) => patch.spans === null || this.#numbersOf(patch).length > 0)
      .map((patch) => {
        if (patch.shape === 'spot') return { ...patch, points: this.#pointsOf(patch) };
        if (patch.shape === 'brush') {
          const strokes = this.#frames.flatMap(({ picture }, index) =>
            strokesIn(patch, picture, index + 1),
          );
          return { ...patch, strokes };
        }
        const { spans, ...area } = patch;
        return { ...area, frames: spans && this.#numbersOf(patch) };
      });
  }

  /** The points of a spot with the places of their pictures in the video. */
  #pointsOf({ points }) {
    return this.#frames.flatMap(({ picture }, index) =>
      points.has(picture) ? [[index + 1, ...points.get(picture)]] : [],
    );
  }

  #isUsed({ spans, points, strokes }, index) {
    if (spans === null) return true;
    const frame = this.#frames[index];
    if (frame === undefined) return false;
    if (points) return points.has(frame.picture);
    if (strokes) return strokes.some(({ picture }) => picture === frame.picture);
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
    this.#note = '';
    this.render();
    this.#onChange();
  }

  #setMode(mode) {
    const wasPicking = this.#mode === 'pick';
    this.#mode = mode;
    this.#note = '';
    this.#stroke = null;
    if (LEFTOVER_MODES.includes(mode)) this.#showResult();
    else if (mode !== null) this.#showOriginal();
    else if (wasPicking) this.#showLeftovers();
    this.render();
  }

  /** Goes back to the picture without background after a color was picked for a leftover. */
  #showLeftovers() {
    if (this.#selected !== null && !isArea(this.#selected)) this.#showResult();
  }

  get #isPainting() {
    return BRUSHES.includes(this.#mode);
  }

  /** Selects what will be painted on. Without one, the first stroke makes a new one. */
  #takeBrush(mode) {
    if (this.#selected?.shape === 'brush') return;
    // The eraser needs something to erase, best of all in this picture.
    const brushes = this.#patches.filter(({ shape }) => shape === 'brush');
    this.#selected =
      mode === 'eraser'
        ? (brushes.findLast((patch) => this.#isUsed(patch, this.#index)) ?? brushes.at(-1) ?? null)
        : null;
  }

  #endStroke() {
    const stroke = this.#stroke;
    this.#stroke = null;
    this.#fresh.push(stroke);
    if (this.#selected?.shape === 'brush') this.#selected.strokes.push(stroke);
    else {
      this.#selected = { shape: 'brush', color: null, strokes: [stroke] };
      this.#patches.push(this.#selected);
    }
    this.#changed();
  }

  /** Takes back the last stroke in this picture. */
  #undoStroke() {
    const patch = this.#selected;
    const current = this.#frames[this.#index]?.picture;
    if (patch?.shape !== 'brush' || this.#stroke !== null) return;
    const index = patch.strokes.findLastIndex(({ picture }) => picture === current);
    if (index < 0) return;
    const [stroke] = patch.strokes.splice(index, 1);
    this.#fresh = this.#fresh.filter((other) => other !== stroke);
    if (patch.strokes.length === 0) {
      this.#patches = this.#patches.filter((other) => other !== patch);
      this.#selected = null;
      if (this.#mode === 'eraser') this.#mode = null;
    }
    this.#changed();
  }

  /** Changes the selected patch. */
  #edit(changes) {
    if (this.#selected === null) return;
    Object.assign(this.#selected, changes);
    this.#changed();
  }

  #editSpan(changed) {
    if (find('patch-always').checked) return this.#edit({ spans: null });
    const inputs = [find('patch-from'), find('patch-to')];
    if (inputs.some(({ value }) => value === '')) {
      // Chosen for the first time. The picture in view is a start.
      return this.#edit({ spans: this.#spansOf(this.#index + 1, this.#index + 1) });
    }
    if (!inputs.every((input) => input.reportValidity())) return;
    let [first, last] = inputs.map((input) => input.valueAsNumber);
    // The number just typed stays, and the other one follows if it is on the wrong side.
    if (changed === 'patch-to') first = Math.min(first, last);
    else last = Math.max(first, last);
    this.#edit({ spans: this.#spansOf(first, last) });
  }

  /** Leaves out pictures of the selected spot, but never all of them. */
  #keepPoints(isKept) {
    const current = this.#frames[this.#index]?.picture;
    const points = [...this.#selected.points].filter(([picture]) => isKept(picture === current));
    if (points.length > 0) this.#edit({ points: new Map(points) });
  }

  /**
   * Lets the program look for a spot at `place` in the picture with this index, and in the ones
   * around it unless `isSingle`. Gives `target` and `points`, or null after telling what is wrong.
   */
  async #search({ index, place: [x, y], tolerance, target, isSingle }) {
    if (this.#isSearching) return null;
    const sizeOf = ({ picture: { width, height } }) => `${width}x${height}`;
    const all = this.#frames;
    const isOther = (frame) => sizeOf(frame) !== sizeOf(all[index]);
    const next = isSingle ? [] : all.slice(index + 1);
    const earlier = isSingle ? [] : all.slice(0, index).reverse();
    // Pictures of another size do not go together.
    const [after, before] = [next, earlier].map((frames) => {
      const end = frames.findIndex(isOther);
      return end < 0 ? frames : frames.slice(0, end);
    });
    const pictures = [all[index], ...after, ...before].map(({ picture }) => picture);
    this.#isSearching = true;
    this.#note = isSingle ? '檢查中…' : '正在前後的張裡找同一塊…';
    this.render();
    let result = null;
    let problem = '';
    try {
      const request = {
        x,
        y,
        tolerance,
        target,
        after: after.length,
        pictures: pictures.map(({ file }) => ({ name: file.name, size: file.size })),
      };
      const response = await send('/follow', body(request, pictures));
      const answer = await response.json();
      if (response.ok) result = answer;
      else problem = answer.problem ?? SERVER_GONE;
    } catch (error) {
      console.error(error);
      problem = SERVER_GONE;
    }
    this.#isSearching = false;
    if (result?.large) {
      problem = '選到的範圍太大，沒有清除。這個功能只清小塊，大塊的請到「修補」用方形或橢圓形蓋住。';
    } else if (result?.points.length === 0) {
      problem =
        target === null
          ? '這裡找不到可以清除的小塊，請再點一次。'
          : '這裡沒有顏色相近的小塊。顏色不同的請按「點選清除」另外加一塊。';
    }
    this.#note = problem;
    this.render();
    if (problem) return null;
    const points = result.points.map(([number, ...point]) => [pictures[number], point]);
    return { target: result.target, points: new Map(points) };
  }

  /** Adds the spot at this place, or the pictures that the selected spot lacks. */
  async #addSpot({ x, y }) {
    const index = this.#index;
    const { picture } = this.#frames[index];
    const known = this.#mode === 'more' ? this.#selected : null;
    const tolerance = known?.tolerance ?? USUAL_TOLERANCE;
    const found = await this.#search({
      index,
      place: [x, y],
      tolerance,
      target: known?.target ?? null,
      isSingle: false,
    });
    if (found === null) return;
    let patch = known;
    if (known === null) {
      patch = { shape: 'spot', ...found, tolerance, color: null };
      this.#patches.push(patch);
    } else if (this.#patches.includes(known)) {
      // Other pictures that were found before stay as they are.
      const here = found.points.get(picture);
      known.points = new Map([...found.points, ...known.points, [picture, here]]);
    } else return;
    this.#selected = patch;
    this.#mode = null;
    this.#changed();
  }

  #showTolerance() {
    find('spot-tolerance-text').textContent = find('spot-tolerance').value;
  }

  async #changeTolerance() {
    const patch = this.#selected;
    const tolerance = find('spot-tolerance').valueAsNumber;
    const { target, points } = patch;
    const isHere = this.#isUsed(patch, this.#index);
    const index = isHere ? this.#index : (this.#numbersOf(patch)[0]?.[0] ?? 0) - 1;
    if (index < 0) return this.render();
    const place = points.get(this.#frames[index].picture);
    // Otherwise nothing would be cleared, without any hint why.
    if ((await this.#search({ index, place, tolerance, target, isSingle: true })) === null) return;
    patch.tolerance = tolerance;
    this.#changed();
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
    this.#note = '';
    if (isArea(patch)) this.#showOriginal();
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
    for (const [id, mode] of Object.entries(MODES)) {
      find(id).disabled = isEmpty;
      find(id).setAttribute('aria-pressed', String(this.#mode === mode));
    }
    if (!this.#patches.some(({ shape }) => shape === 'brush')) find('erase-brush').disabled = true;
    const isLeftoverMode =
      this.#mode === 'pick' ? !isArea(selected) : LEFTOVER_MODES.includes(this.#mode);
    const usual = this.#isKeyed ? KEYED_HINT : UNKEYED_HINT;
    // Only a search for a spot leaves a note.
    find('leftover-hint').textContent = this.#note || (isLeftoverMode ? HINTS[this.#mode] : usual);
    find('patch-hint').textContent =
      this.#mode === null || isLeftoverMode ? AREA_HINT : HINTS[this.#mode];
    for (const [kind, { list, tools }] of Object.entries(PANELS)) {
      this.#renderList(find(list), this.#listed(kind));
      find(tools).hidden = selected === null || kindOf(selected) !== kind;
    }
    find('fill').hidden = selected === null;
    find('spot-tools').hidden = selected?.shape !== 'spot';
    find('brush-tools').hidden = selected?.shape !== 'brush' && !this.#isPainting;
    // The size can be chosen before the first stroke.
    if (this.#isPainting) find('leftover-tools').hidden = false;
    this.#renderFrameTools();
    if (selected === null) return;
    const tools = find(PANELS[kindOf(selected)].tools);
    if (find('fill').parentElement !== tools) tools.prepend(find('fill'));
    const { color, spans } = selected;
    find('patch-green').checked = color === null;
    find('patch-colored').checked = color !== null;
    if (color !== null) find('patch-color').value = toHex(color);
    if (!isArea(selected)) return;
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

  #renderList(list, patches) {
    list.hidden = patches.length === 0;
    list.replaceChildren(
      ...patches.map((patch, index) => {
        const label = `${index + 1}. ${NAMES[patch.shape]}`;
        const choose = document.createElement('button');
        choose.type = 'button';
        choose.setAttribute('aria-pressed', String(patch === this.#selected));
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
  }

  /** The tools that depend on the picture in view. */
  #renderFrameTools() {
    const patch = this.#selected;
    find('brush-size-text').textContent = `${BRUSH_SIZES[find('brush-size').valueAsNumber]}%`;
    find('brush-undo').disabled = patch?.shape !== 'brush' || !this.#isUsed(patch, this.#index);
    if (patch?.shape !== 'spot') return;
    const isHere = this.#isUsed(patch, this.#index);
    for (const id of ['spot-drop', 'spot-only']) {
      find(id).disabled = !isHere || patch.points.size === 1 || this.#isSearching;
    }
    find('spot-more').disabled = this.#isSearching;
    find('spot-tolerance').disabled = this.#isSearching;
    if (!this.#isSearching) find('spot-tolerance').valueAsNumber = patch.tolerance;
    this.#showTolerance();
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
    this.#overlay.classList.toggle('passive', this.#isResult && this.#mode === null);
    const selected = this.#selected;
    const scale = this.#canvas.clientWidth / width || 1;
    const hasRing = this.#isPainting && this.#brushSize * width * scale >= MIN_RING;
    this.#overlay.classList.toggle('painting', hasRing);
    this.#overlay.replaceChildren();
    this.#patches.forEach((patch, index) => {
      const isUsed = this.#isUsed(patch, this.#index);
      if (!isUsed && patch !== selected) return;
      if (patch.shape === 'spot') {
        // The result only needs a mark for the selected one.
        if (isUsed && (patch === selected || !this.#isResult)) this.#renderRing(patch, index, scale);
        return;
      }
      if (this.#isResult) return;
      if (patch.shape === 'brush') {
        if (isUsed) this.#overlay.append(...this.#drawn(patch, index));
        return;
      }
      const shape = newShape(patch.shape);
      place(shape, this.#toCanvas(patch));
      shape.dataset.patch = String(index);
      shape.classList.toggle('selected', patch === selected);
      shape.classList.toggle('unused', !isUsed);
      shape.style.fill = isUsed ? this.#colorOf(patch) : 'transparent';
      this.#overlay.append(shape);
    });
    this.#renderBrush();
    if (!isArea(selected) || this.#mode !== null || this.#isResult) return;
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

  /** What a brush covers in this picture, as it is after its eraser. */
  #drawn(patch, index) {
    const { width, height } = this.#canvas;
    const whole = { x: 0, y: 0, width, height };
    const mask = newElement('mask');
    mask.id = `strokes-${index}`;
    mask.setAttribute('maskUnits', 'userSpaceOnUse');
    place(mask, whole);
    const { picture } = this.#frames[this.#index];
    const strokes = patch.strokes.filter((stroke) => stroke.picture === picture);
    if (this.#stroke !== null && patch === this.#selected) strokes.push(this.#stroke);
    for (const stroke of strokes) {
      const line = this.#lineOf(stroke);
      line.style.stroke = stroke.erase ? '#000' : '#fff';
      mask.append(line);
    }
    const area = newShape('rectangle');
    place(area, whole);
    area.classList.add('painted');
    area.style.fill = this.#colorOf(patch);
    area.setAttribute('mask', `url(#${mask.id})`);
    return [mask, area];
  }

  /** The strokes that the picture does not show yet, and the brush under the pointer. */
  #renderBrush() {
    const selected = this.#selected?.shape === 'brush' ? this.#selected : null;
    // Before the background is removed, strokes are drawn as a part of their patch.
    const strokes = this.#isResult ? [...this.#fresh] : [];
    const isDrawn = !this.#isResult && selected !== null && this.#isUsed(selected, this.#index);
    if (this.#stroke !== null && !isDrawn) strokes.push(this.#stroke);
    for (const stroke of strokes) {
      const line = this.#lineOf(stroke);
      line.classList.add('fresh');
      line.classList.toggle('eraser', stroke.erase);
      this.#overlay.append(line);
    }
    if (!this.#isPainting || this.#pointer === null) return;
    const { x, y } = this.#toCanvas({ ...this.#pointer, width: 0, height: 0 });
    const size = this.#brushSize * this.#canvas.width;
    const cursor = newShape('ellipse');
    place(cursor, { x: x - size / 2, y: y - size / 2, width: size, height: size });
    cursor.classList.add('ring', 'selected');
    this.#overlay.append(cursor);
  }

  get #brushSize() {
    return BRUSH_SIZES[find('brush-size').valueAsNumber] / 100;
  }

  #lineOf({ size, points }) {
    const { width, height } = this.#canvas;
    const places = points.map(([x, y]) => `${x * width},${y * height}`);
    // A line needs two places, also for a dot.
    if (places.length === 1) places.push(places[0]);
    const line = newElement('polyline');
    line.setAttribute('points', places.join(' '));
    line.style.strokeWidth = String(size * width);
    line.classList.add('stroke');
    return line;
  }

  #renderRing(patch, index, scale) {
    const [x, y] = patch.points.get(this.#frames[this.#index].picture);
    const radius = RING_RADIUS / scale;
    const ring = newShape('ellipse');
    place(ring, {
      x: x * this.#canvas.width - radius,
      y: y * this.#canvas.height - radius,
      width: 2 * radius,
      height: 2 * radius,
    });
    ring.dataset.patch = String(index);
    ring.classList.add('ring');
    ring.classList.toggle('selected', patch === this.#selected);
    this.#overlay.append(ring);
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
    // Anywhere else, the view moves.
    if (this.#mode !== null || 'handle' in dataset || 'patch' in dataset) event.stopPropagation();
    const start = this.#placeOf(event);
    if (this.#mode === 'pick') {
      this.#mode = null;
      this.#edit({ color: this.#colorAt(start) });
      this.#showLeftovers();
      return;
    }
    if (this.#mode === 'spot' || this.#mode === 'more') {
      void this.#addSpot(start);
      return;
    }
    if (this.#isPainting) {
      const { picture } = this.#frames[this.#index];
      const erase = this.#mode === 'eraser';
      this.#stroke = { picture, size: this.#brushSize, erase, points: [rounded(start)] };
      this.#pointer = start;
      this.#overlay.focus({ preventScroll: true });
      this.#overlay.setPointerCapture(event.pointerId);
      this.#renderOverlay();
      return;
    }
    if (this.#mode !== null) {
      this.#drag = { start, box: null, handle: null };
    } else if (dataset.handle !== undefined && isArea(this.#selected)) {
      this.#drag = { start, box: { ...this.#selected }, handle: HANDLES[dataset.handle] };
    } else if (dataset.patch !== undefined) {
      this.#selected = this.#patches[dataset.patch];
      this.#note = '';
      this.render();
      // The program found the place of a spot.
      if (!isArea(this.#selected)) return;
      this.#drag = { start, box: { ...this.#selected }, handle: null };
    } else {
      this.#selected = null;
      this.render();
      return;
    }
    this.#overlay.focus({ preventScroll: true });
    this.#overlay.setPointerCapture(event.pointerId);
  };

  #onPointerMove = (event) => {
    if (this.#isPainting) {
      this.#pointer = this.#placeOf(event);
      if (this.#stroke !== null) this.#extend(event);
      this.#renderOverlay();
      return;
    }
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

  /** Adds the way of the pointer to the stroke. */
  #extend(event) {
    const { points } = this.#stroke;
    const { width, height, clientWidth } = this.#canvas;
    const step = Math.max(STROKE_STEP * (width / clientWidth), FINE_STEP);
    // Quick movements arrive as several places at once.
    for (const single of [...event.getCoalescedEvents(), event]) {
      const place = this.#placeOf(single);
      const [x, y] = points.at(-1);
      if (Math.hypot((place.x - x) * width, (place.y - y) * height) >= step) {
        points.push(rounded(place));
      }
    }
  }

  #onPointerUp = () => {
    if (this.#stroke !== null) {
      this.#endStroke();
      return;
    }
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
    } else if (isArea(patch) && (x !== 0 || y !== 0)) {
      const step = event.shiftKey ? 10 : 1;
      this.#edit({
        x: clamp(patch.x + (x * step) / this.#canvas.width, 0, 1 - patch.width),
        y: clamp(patch.y + (y * step) / this.#canvas.height, 0, 1 - patch.height),
      });
    } else return;
    event.preventDefault();
  };
}

function isArea(patch) {
  return patch !== null && AREAS.includes(patch.shape);
}

function kindOf(patch) {
  return isArea(patch) ? 'area' : 'leftover';
}

/** The strokes of a brush in one picture, the way the program takes them. */
function strokesIn({ strokes }, wanted, frame) {
  return strokes
    .filter(({ picture }) => picture === wanted)
    .map(({ picture, ...stroke }) => ({ frame, ...stroke }));
}

/** Fine enough for every picture, and short in a record. */
function rounded({ x, y }) {
  return [x, y].map((share) => Number(share.toFixed(5)));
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
  return newElement(shape === 'rectangle' ? 'rect' : 'ellipse');
}

function newElement(name) {
  return document.createElementNS('http://www.w3.org/2000/svg', name);
}

function place(shape, { x, y, width, height }) {
  const values =
    shape.tagName === 'ellipse'
      ? { cx: x + width / 2, cy: y + height / 2, rx: width / 2, ry: height / 2 }
      : { x, y, width, height };
  for (const [name, value] of Object.entries(values)) shape.setAttribute(name, String(value));
}
