import type { ReleaseSummary } from "../../types/album";

// A recommendation from the loaded page, not a canonical MusicBrainz edition.
const specialEdition = /\b(?:promo(?:tional)?|advance|sampler|deluxe|expanded|anniversary|special|limited|bonus|remaster(?:ed)?|reissue|demo|bootleg|unofficial|test pressing|advance copy)\b/i;
const normalized = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();

function rank(edition: ReleaseSummary, title: string, year: number | null): number[] {
  const status = normalized(edition.status);
  const statusRank = status === "official" ? 0 : !status ? 1 : 2;
  const titleMatches = normalized(edition.title) === normalized(title);
  const variant = specialEdition.test(edition.disambiguation) || (!titleMatches && specialEdition.test(edition.title));
  const cdOnly = edition.formats.length === 1 && normalized(edition.formats[0]) === "cd";
  const releaseYear = /^\d{4}(?:-|$)/.test(edition.date) ? Number(edition.date.slice(0, 4)) : null;
  const distance = releaseYear === null ? Number.MAX_SAFE_INTEGER : year === null ? 0 : Math.abs(releaseYear - year);
  return [statusRank, Number(variant), Number(!titleMatches), Number(!cdOnly), distance];
}

export function preferredEdition(items: readonly ReleaseSummary[], title: string, year: number | null): ReleaseSummary | undefined {
  let best: ReleaseSummary | undefined;
  let bestRank: number[] = [];
  for (const edition of items) {
    const candidate = rank(edition, title, year);
    const difference = candidate.findIndex((value, index) => value !== bestRank[index]);
    if (!best || (difference !== -1 && candidate[difference] < bestRank[difference])) {
      best = edition;
      bestRank = candidate;
    }
  }
  return best;
}

export function resolveEdition(items: readonly ReleaseSummary[], selectedId: string | null, title: string, year: number | null): ReleaseSummary | undefined {
  return items.find(item => item.id === selectedId) ?? preferredEdition(items, title, year);
}
