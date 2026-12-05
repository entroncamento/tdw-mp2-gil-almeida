import { isExploreSort, isLibrarySort, type AlbumScope, type ExploreSort } from "../types/filters";
import { isLibrarySourceFilter, type LibraryView } from "../types/library";

export const libraryViewValues = {
  "To Listen": "to-listen",
  Listened: "listened",
  Collection: "collection",
} as const satisfies Record<LibraryView, string>;

export function readExploreFilters(params: URLSearchParams) {
  const sort = params.get("sort") ?? "";
  const rawPage = params.get("page") ?? "";
  const parsedPage = /^\d+$/.test(rawPage) ? Number(rawPage) : 1;
  const scope: AlbumScope = params.get("scope") === "all" ? "all" : "main";
  return {
    query: params.get("q") ?? "",
    scope,
    sort: isExploreSort(sort) ? sort : "recent" as const,
    page: Number.isSafeInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1,
  };
}

export function readLibraryFilters(params: URLSearchParams) {
  const view = params.get("view");
  const sort = params.get("sort") ?? "";
  const source = params.get("source") ?? "";
  const activeView: LibraryView = view === "listened" ? "Listened"
    : view === "collection" ? "Collection" : "To Listen";
  return {
    activeView,
    sortOrder: isLibrarySort(sort) ? sort : "newest" as const,
    source: activeView === "To Listen" && isLibrarySourceFilter(source) ? source : "all" as const,
  };
}

export function updateExploreSort(params: URLSearchParams, sort: ExploreSort) {
  return updateParams(params, { sort: sort === "recent" ? null : sort, page: null, record: null });
}

// Clone the router's search parameters instead of mutating its shared object.
// Null removes a parameter; unrelated parameters remain intact.
export function updateParams(params: URLSearchParams, changes: Record<string, string | null>) {
  const next = new URLSearchParams(params);
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) next.delete(key);
    else next.set(key, value);
  }
  return next;
}
