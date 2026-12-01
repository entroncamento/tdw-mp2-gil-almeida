import { updateParams } from "../../utils/urlFilters";

export function normaliseCatalogueQuery(value: string) {
  return value.trim().slice(0, 120).trim();
}

// A committed search is a navigable URL; typing never changes the URL.
export function committedSearch(params: URLSearchParams, input: string) {
  const query = normaliseCatalogueQuery(input);
  return updateParams(params, { q: query || null, page: null, record: null, mode: null });
}

export type GridDensity = "comfortable" | "compact";
export function gridDensity(params: URLSearchParams): GridDensity {
  return params.get("density") === "compact" ? "compact" : "comfortable";
}
