import { say } from './texts.js';

/** At most this many pictures tell what the thing looks like. fade.py does not use more. */
const MAX_FADING = 12;
const MAX_SOLID = 6;
/** Solid pictures further away may show the thing at another place. */
const REACH = 48;
const COLOR = '#c58af9';

const find = (id) => document.getElementById(id);

/**
 * Things that fade in or out over the green screen. Each one has `out`, and with `start` and
 * `end` the pictures around it: when it fades in, the last one without it and the first one where
 * it is solid, and when it fades out, the opposite. `end` is null until it is chosen. Both have a
 * `clip` and count its pictures in the whole folder, so that they stay when folders are moved.
 */
export class Fades {
  #onChange;
  #showPicture;
  #fades = [];
  #frames = [];
  /** For each picture of the video its number in its folder. */
  #numbers = [];
  #index = 0;

  constructor({ onChange, showPicture }) {
    this.#onChange = onChange;
    this.#showPicture = showPicture;
    find('add-fade').addEventListener('click', () => {
      this.#fades.push({ out: false, start: this.#place(this.#index), end: null });
      this.#changed();
    });
  }

  /** All chosen pictures in order, each with its `clip`. */
  set(frames) {
    const known = new Map();
    this.#numbers = frames.map(({ clip, picture }) => {
      if (!known.has(clip)) {
        known.set(clip, new Map(clip.pictures.map((each, index) => [each, index + 1])));
      }
      return known.get(clip).get(picture);
    });
    this.#frames = frames;
    this.render();
  }

  /** `index` is -1 while a picture is in view that the video does not use. */
  showIndex(index) {
    const wasUsed = this.#index >= 0;
    this.#index = index;
    if (wasUsed !== index >= 0) this.render();
  }

  toRecord(clips) {
    const kept = (place) =>
      place && clips.includes(place.clip) ? { ...place, clip: clips.indexOf(place.clip) } : null;
    return this.#fades
      .map(({ out, start, end }) => ({ out, start: kept(start), end: kept(end) }))
      .filter(({ start }) => start !== null);
  }

  /** The opposite, as for patches. */
  fromRecord(fades, clips, numberIn) {
    const opened = (place) => {
      const number = place && clips[place.clip] ? numberIn(place.clip, place.number) : undefined;
      return number === undefined ? null : { clip: clips[place.clip], number };
    };
    this.#fades = fades
      .map(({ out, start, end }) => ({ out, start: opened(start), end: opened(end) }))
      .filter(({ start }) => start !== null);
  }

  /** What the timeline shows. */
  get bars() {
    return this.#fades.flatMap((fade, index) => {
      const [first, last] = this.#ends(fade);
      if (first < 0) return [];
      const isWhole = last > first;
      return [
        {
          name: `${index + 1}. ${say(fade.out ? 'fadeOut' : 'fadeIn')}`,
          tab: 'key',
          group: say('key'),
          color: COLOR,
          parts: [isWhole ? [first + 1, last + 1] : [first + 1, first + 1]],
          isSelected: false,
          select: () => this.#showPicture(isWhole ? Math.floor((first + last) / 2) : first),
        },
      ];
    });
  }

  /** What fades in this picture, the way the program takes it, and the pictures to send for it. */
  at(index) {
    return this.#request(([first, last]) => first < index && index < last);
  }

  /** The same for the whole video. */
  get values() {
    return this.#request(([first, last]) => first >= 0 && last > first + 1);
  }

  #request(isWanted) {
    const listed = [];
    const pictures = [];
    for (const fade of this.#fades) {
      const [first, last] = this.#ends(fade);
      if (first < 0 || !isWanted([first, last])) continue;
      const list = (index) => {
        const { picture } = this.#frames[index];
        pictures.push(picture);
        return { name: picture.file.name, size: picture.file.size, number: index + 1 };
      };
      // The order is that of the pictures.
      listed.push({
        first: first + 1,
        last: last + 1,
        before: list(fade.out ? last : first),
        fading: some(range(first + 1, last - 1), MAX_FADING).map(list),
        solid: some(this.#solid(fade, first, last), MAX_SOLID).map(list),
      });
    }
    return { listed, pictures };
  }

  /** The places of the pictures where all of the thing is there. */
  #solid(fade, first, last) {
    const others = this.#fades.filter((other) => other !== fade).map((other) => this.#ends(other));
    if (fade.out) {
      // Before the end of another one, it may not have been solid.
      const from = others.map(([, end]) => end).filter((end) => end <= first);
      return range(Math.max(0, first - REACH, ...from), first);
    }
    const to = others.map(([start]) => start).filter((start) => start >= last);
    return range(last, Math.min(this.#frames.length - 1, last + REACH, ...to));
  }

  /** The places of both ends in the video, counted from 0, or -1. */
  #ends({ start, end }) {
    return [this.#indexOf(start), this.#indexOf(end)];
  }

  /** The picture itself may be left out of the video. Then the nearest one of its folder counts. */
  #indexOf(place) {
    let best = -1;
    let distance = Infinity;
    if (place === null) return best;
    this.#frames.forEach(({ clip }, index) => {
      const away = Math.abs(this.#numbers[index] - place.number);
      if (clip !== place.clip || away >= distance) return;
      best = index;
      distance = away;
    });
    return best;
  }

  #place(index) {
    return { clip: this.#frames[index].clip, number: this.#numbers[index] };
  }

  #changed() {
    this.render();
    this.#onChange();
  }

  render() {
    find('add-fade').disabled = this.#frames.length === 0 || this.#index < 0;
    find('fade-list').hidden = this.#fades.length === 0;
    find('fade-list').replaceChildren(...this.#fades.map((fade, index) => this.#row(fade, index)));
  }

  #row(fade, index) {
    const kind = document.createElement('select');
    kind.setAttribute('aria-label', say('fadeKind'));
    kind.append(new Option(say('fadeIn'), 'in'), new Option(say('fadeOut'), 'out'));
    kind.value = fade.out ? 'out' : 'in';
    kind.addEventListener('change', () => {
      fade.out = kind.value === 'out';
      this.#changed();
    });
    const remove = document.createElement('button');
    Object.assign(remove, { type: 'button', textContent: '✕', title: say('delete') });
    remove.setAttribute('aria-label', say('deleteOf', `${index + 1}. ${say('fades')}`));
    remove.addEventListener('click', () => {
      this.#fades = this.#fades.filter((other) => other !== fade);
      this.#changed();
    });
    const header = document.createElement('header');
    const title = document.createElement('span');
    title.append(`${index + 1}. `, kind);
    header.append(title, remove);

    const names = fade.out ? ['beforeFadeOut', 'afterFadeOut'] : ['beforeFadeIn', 'afterFadeIn'];
    const ends = this.#ends(fade);
    const row = document.createElement('li');
    row.append(
      header,
      this.#end(fade, 'start', say(names[0]), ends[0]),
      this.#end(fade, 'end', say(names[1]), ends[1]),
    );
    let text = '';
    if (ends[0] < 0) text = say('fadeUnused');
    else if (fade.end === null) text = say('fadeNeedsEnd', say(names[1]));
    else if (ends[1] < 0) text = say('fadeUnused');
    else if (ends[1] <= ends[0]) text = say('fadeWrongOrder');
    if (text) {
      const note = document.createElement('p');
      note.className = 'problem';
      note.textContent = text;
      row.append(note);
    }
    return row;
  }

  /** One of the two pictures: its number in the video, which can be typed, and a button. */
  #end(fade, key, name, index) {
    const input = document.createElement('input');
    Object.assign(input, { type: 'number', min: 1, max: Math.max(1, this.#frames.length), step: 1 });
    input.value = index < 0 ? '' : index + 1;
    input.disabled = this.#frames.length === 0;
    input.addEventListener('change', () => {
      if (input.value === '' || !input.reportValidity()) return;
      fade[key] = this.#place(input.valueAsNumber - 1);
      this.#changed();
      this.#showPicture(this.#indexOf(fade[key]));
    });
    const label = document.createElement('label');
    label.append(`${name} `, input);
    const use = document.createElement('button');
    Object.assign(use, { type: 'button', textContent: say('useThis') });
    use.setAttribute('aria-label', `${name}: ${say('useThis')}`);
    use.disabled = this.#frames.length === 0 || this.#index < 0;
    use.addEventListener('click', () => {
      fade[key] = this.#place(this.#index);
      this.#changed();
    });
    const line = document.createElement('div');
    line.className = 'end-of-fade';
    line.append(label, use);
    return line;
  }
}

function range(first, last) {
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, index) => first + index);
}

/** At most this many of them, evenly spread, with the first and the last one. */
function some(items, most) {
  if (items.length <= most) return items;
  return range(0, most - 1).map((n) => items[Math.round((n * (items.length - 1)) / (most - 1))]);
}
