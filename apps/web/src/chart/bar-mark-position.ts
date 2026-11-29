const DEFAULT_BOTTOM_INSET = 12;

/**
 * Project a bar mark's vertical center near the pane bottom while keeping its
 * full circular hit/paint geometry inside the pane. Returns null when the mark
 * cannot fit vertically, so callers can omit both its rendering and interaction.
 */
export function barMarkCenterY(
  clip: { x: number; y: number; width: number; height: number },
  radius: number,
): number | null {
  if (![clip.x, clip.y, clip.width, clip.height, radius].every(Number.isFinite) ||
    clip.width <= 0 || clip.height <= 0 || radius < 0 || radius * 2 > clip.height) {
    return null;
  }

  const minY = clip.y + radius;
  const maxY = clip.y + clip.height - radius;
  const preferredY = clip.y + clip.height - DEFAULT_BOTTOM_INSET;
  return Math.min(maxY, Math.max(minY, preferredY));
}
