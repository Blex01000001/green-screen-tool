/** Touchpads send many small moves. This much of them is one step, and so is a notch of a wheel. */
const STEP = 50;

/**
 * Turning the mouse wheel over `area` moves `slider` by one picture for each notch: down goes
 * on, up goes back. The slider then acts as if it had been dragged.
 */
export function moveWithWheel(area, slider) {
  let turned = 0;
  area.addEventListener(
    'wheel',
    (event) => {
      // Ctrl and the wheel make the page larger or smaller.
      if (event.ctrlKey || slider.matches(':disabled')) return;
      // Otherwise the list below the pointer would scroll as well.
      event.preventDefault();
      // Some browsers count lines instead of pixels, and only for real wheels.
      const delta = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? event.deltaY : event.deltaY * STEP;
      turned = Math.sign(delta) === Math.sign(turned) ? turned + delta : delta;
      if (Math.abs(turned) < STEP) return;
      const before = slider.value;
      slider.valueAsNumber += Math.sign(turned);
      turned = 0;
      if (slider.value !== before) slider.dispatchEvent(new Event('input', { bubbles: true }));
    },
    { passive: false },
  );
}
