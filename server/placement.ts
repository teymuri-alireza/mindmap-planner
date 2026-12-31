export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const overlap = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * How far down to move a group of arriving boxes: zero if none of them would cover
 * an existing box, otherwise enough to place the whole group below all existing ones.
 */
export function placementShift(incoming: Box[], present: Box[]): number {
  if (!incoming.some((a) => present.some((b) => overlap(a, b)))) return 0;
  const bottom = present.reduce((max, b) => Math.max(max, b.y + b.height), -Infinity);
  const top = incoming.reduce((min, a) => Math.min(min, a.y), Infinity);
  return bottom + 40 - top;
}
