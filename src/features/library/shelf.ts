import type { ReleaseSummary } from "../../types/album";
import { isMusicBrainzId } from "../../utils/musicbrainzId";

// A stable editorial colour, not an assertion about the actual packaging.
const palette = ["#a43d2c", "#9bbfd1", "#285967", "#d8d8d2", "#375441", "#e3da58", "#6a1922", "#c2aed7", "#242b37", "#d8a66a"];
export function shelfColour(id: string): string {
  let hash = 0;
  for (const char of id) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
  return palette[hash % palette.length];
}
export function spineInk(hex: string): "#000000" | "#ffffff" {
  const channels = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const luminance = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  return luminance > 0.179 ? "#000000" : "#ffffff";
}
export function shelfIndex(items: { key: string }[], selected: string | null): number {
  return Math.max(0, items.findIndex(item => item.key === selected));
}

// Only a single CD format is supported by the current jewel case model.
// A release-group identifier must never be substituted for an edition identifier.
export function inspectableEdition(edition?: ReleaseSummary): ReleaseSummary | undefined {
  return edition && isMusicBrainzId(edition.id) && edition.formats.length === 1 && edition.formats[0].trim().toLowerCase() === "cd" ? edition : undefined;
}

export function shelfTarget(index: number, count: number, key: string): number | null {
  if (count < 1) return null;
  const target = key === "ArrowLeft" ? index - 1 : key === "ArrowRight" ? index + 1 : key === "Home" ? 0 : key === "End" ? count - 1 : -1;
  return target >= 0 && target < count ? target : null;
}
