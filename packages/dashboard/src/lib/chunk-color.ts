export function chunkColor(index: number, alpha = 0.35): string {
  const hue = (index * 137.508) % 360;
  return `hsl(${hue}, 70%, 75% / ${alpha})`;
}

export function chunkColorSolid(index: number): string {
  const hue = (index * 137.508) % 360;
  return `hsl(${hue}, 60%, 55%)`;
}
