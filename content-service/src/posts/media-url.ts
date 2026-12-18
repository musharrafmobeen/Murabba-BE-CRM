type MediaRef = { id: string; path: string };

/** `media` must already be ordered by sortOrder. */
export function thumbnailUrlFor(
  coverMediaId: string | null | undefined,
  media: MediaRef[],
): string | null {
  const cover = coverMediaId
    ? media.find((m) => m.id === coverMediaId)
    : undefined;
  const pick = cover ?? media[0];
  return pick ? `/uploads/${pick.path}` : null;
}
