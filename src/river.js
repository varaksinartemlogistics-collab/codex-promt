export const riverWidth = 6;
export const riverX = (z) =>
  24 + 2.7 * Math.sin(z * 0.095) + 1.2 * Math.sin(z * 0.23 + 1);

export function onBridge(x, z, extra = 0) {
  return Math.abs(x - riverX(z)) <= riverWidth / 2 + 1 + extra;
}
