// The names, limits and usual values are those of keyer.py.
const RANGES = [
  ['shrink', '邊緣內縮', '像素', 10, 0.5, 0, '輪廓殘留一圈雜邊時調高。太高會吃掉細的頭髮。'],
  ['feather', '邊緣柔化', '像素', 5, 0.5, 0, '讓輪廓變模糊，減少鋸齒。'],
  ['clear', '清除殘留', '%', 45, 1, 10, '背景還有淡淡的髒點或薄霧時調高。'],
  ['solid', '補實角色', '%', 30, 1, 5, '角色身上變成半透明時調高。'],
  ['despill', '去綠邊範圍', '像素', 8, 0.5, 4.5, '輪廓內側泛綠時調高，邊緣顏色不對時調低。'],
];

/** The settings for cutting out, which apply to all pictures. */
export class LookSettings {
  #inputs = new Map();
  #watermarks = document.getElementById('watermarks');

  constructor(onChange) {
    for (const [key, title, unit, max, step, usual, hint] of RANGES) {
      const input = document.createElement('input');
      Object.assign(input, { type: 'range', min: 0, max, step, value: usual });
      input.defaultValue = String(usual);
      const value = document.createElement('span');
      const show = () => (value.textContent = `${input.value} ${unit}`);
      const note = document.createElement('small');
      note.textContent = hint;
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
