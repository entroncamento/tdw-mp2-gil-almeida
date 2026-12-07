import { isMusicBrainzId } from "../../../utils/musicbrainzId";
import type { AlbumMatch } from "./discoverySearch";

function normalise(text: string) {
  return text.toLowerCase().replace(/['’‘ʼ]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

type Statement = { rank?: string; mainsnak?: { datavalue?: { value?: unknown } } };
type Entity = { labels?: { en?: { value: string } }; claims?: Record<string, Statement[]> };
function values(entity: Entity, property: string) {
  return (entity.claims?.[property] ?? []).filter(s => s.rank !== "deprecated").map(s => s.mainsnak?.datavalue?.value);
}

export async function wikidataMatches(title: string, artist: string, signal?: AbortSignal): Promise<AlbumMatch[]> {
  const timeout = AbortSignal.timeout(6000);
  const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout;
  async function request(params: Record<string, string>) {
    const query = new URLSearchParams({ ...params, format: "json", origin: "*" });
    const res = await fetch(`https://www.wikidata.org/w/api.php?${query}`, { credentials: "omit", signal: deadline });
    if (!res.ok) throw new Error("Wikidata unavailable");
    const data = await res.json();
    if (data.error) throw new Error("Wikidata unavailable");
    return data;
  }

  const search = await request({ action: "wbsearchentities", search: title, language: "en", limit: "10" });
  const ids = (search.search ?? []).filter((hit: {id: string; label?: string}) =>
    /^Q\d+$/.test(hit.id) && normalise(hit.label ?? "") === normalise(title)
  ).map((hit: {id: string}) => hit.id);
  if (!ids.length) return [];
  const records = await request({ action: "wbgetentities", ids: ids.join("|"), props: "claims" });
  const candidates = Object.values(records.entities ?? {}).flatMap(raw => {
    const item = raw as Entity;
    const performers = values(item, "P175");
    if (performers.length !== 1) return [];
    const performer = (performers[0] as {id?: string} | undefined)?.id;
    if (!performer || !/^Q\d+$/.test(performer)) return [];
    return values(item, "P436").flatMap(id =>
      typeof id === "string" && isMusicBrainzId(id) ? [{ id, performer }] : []);
  });
  if (!candidates.length) return [];
  const artists = await request({ action: "wbgetentities", ids: [...new Set(candidates.map(c => c.performer))].join("|"), props: "labels", languages: "en" });
  const matches = new Map<string, AlbumMatch>();
  for (const { id, performer } of candidates) {
    if (normalise(artists.entities?.[performer]?.labels?.en?.value ?? "") === normalise(artist)) {
      matches.set(id, { id, title, date: null });
    }
  }
  return [...matches.values()];
}
