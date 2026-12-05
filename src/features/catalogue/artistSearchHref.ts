/** Start a fresh catalogue search, without carrying the current page or filters. */
export function artistSearchHref(artist: string): string {
  const query = artist.trim().slice(0, 120).trim();
  return query ? `/?${new URLSearchParams({ q: query })}` : "/";
}
