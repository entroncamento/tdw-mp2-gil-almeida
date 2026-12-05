/** UTC is the diary's explicit calendar timezone, matching the API. */
export function monthGrid(month: string) {
  const [year, value] = month.split("-").map(Number);
  const first = new Date(Date.UTC(year, value - 1, 1));
  const last = new Date(Date.UTC(year, value, 0)).getUTCDate();
  const leading = (first.getUTCDay() + 6) % 7;
  return [...Array.from({ length: leading }, () => null), ...Array.from({ length: last }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`)];
}
export function moveMonth(month: string, step: number) {
  const [year, value] = month.split("-").map(Number);
  return new Date(Date.UTC(year, value - 1 + step, 1)).toISOString().slice(0, 7);
}
export function percentage(part: number, total: number) { return total > 0 ? Math.max(0, Math.min(100, Math.round(100 * part / total))) : 0; }
export const archiveTabs = ["diary", "collection", "dna", "yearbook"] as const;
export type ArchiveTab = typeof archiveTabs[number];
export function archiveTab(value: string | null): ArchiveTab { return archiveTabs.find(tab => tab === value) ?? "diary"; }
