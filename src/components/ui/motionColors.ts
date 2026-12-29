// Canvas gradients and a worker cannot resolve CSS variables. Read the same
// swatches as the surrounding controls once, outside the animation loop.
export function motionColors(element: Element) {
  const styles = getComputedStyle(element);
  const ink = (name: string, fallback: string) =>
    styles.getPropertyValue('--qd-' + name).trim() || fallback;
  return [
    ink('blue', '#4b6494'), ink('blue-light', '#728dbd'),
    ink('violet', '#705d92'), ink('violet-light', '#9583b8'),
  ];
}
