import { say } from './texts.js';

// The names, limits and usual values are those of keyer.py.
const RANGES = [
  { key: 'shrink', unit: 'pixels', max: 10, step: 0.5, usual: 0 },
  { key: 'feather', unit: 'pixels', max: 5, step: 0.5, usual: 0 },
  { key: 'clear', unit: 'percent', max: 45, step: 1, usual: 10 },
  { key: 'solid', unit: 'percent', max: 30, step: 1, usual: 5 },
  { key: 'despill', unit: 'pixels', max: 8, step: 0.5, usual: 4.5 },
];

/** The settings for cutting out, which apply to all pictures. */
export class LookSettings {
  #inputs = new Map();
  #watermarks = document.getElementById('watermarks');

  constructor(onChange) {
    for (const { key, unit, max, step, usual } of RANGES) {
      const input = document.createElement('input');
      Object.assign(input, { type: 'range', min: 0, max, step, value: usual });
      input.defaultValue = String(usual);
      const title = document.createElement('span');
      title.dataset.text = key;
      const value = document.createElement('span');
      const show = () => (value.textContent = `${input.value} ${say(unit)}`);
      const note = document.createElement('small');
      note.dataset.text = `${key}Hint`;
      const label = document.createElement('label');
      label.append(title, value, input, note);
      document.getElementById('ranges').append(label);
      this.#inputs.set(key, { input, show });
      show();
      input.addEventListener('input', () => {
        show();
        onChange();
      });
    }
    this.#watermarks.addEventListener('change', onChange);
    document.getElementById('reset').addEventListener('click', () => {
      for (const { input, show } of this.#inputs.values()) {
        input.value = input.defaultValue;
        show();
      }
      this.#watermarks.checked = false;
      onChange();
    });
  }

  /** Has to be called when the page has another language, after its own texts. */
  translate() {
    for (const { show } of this.#inputs.values()) show();
  }

  /** Shows other settings, without calling `onChange`. */
  set values(values) {
    for (const [key, { input, show }] of this.#inputs) {
      input.value = values[key] ?? input.defaultValue;
      show();
    }
    this.#watermarks.checked = values.watermarks === true;
  }

  get values() {
    const numbers = [...this.#inputs].map(([key, { input }]) => [key, input.valueAsNumber]);
    return { ...Object.fromEntries(numbers), watermarks: this.#watermarks.checked };
  }
}
