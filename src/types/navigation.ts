export type Page = "Explore" | "Library" | "About" | "Friends";

export type AlbumReturnPath = "/" | "/library" | `/?${string}` | `/library?${string}`;

export function isLibraryReturnPath(path: AlbumReturnPath): boolean {
  return path === "/library" || path.startsWith("/library?");
}

export function albumReturnPath(state: unknown): AlbumReturnPath {
  if (typeof state === "object" && state !== null && "returnTo" in state) {
    const path = state.returnTo;
    if (typeof path === "string" && /^\/(?:library)?(?:\?[^#]*)?$/.test(path)) {
      return path as AlbumReturnPath;
    }
  }
  return "/";
}

export function catalogueReturnPath(search: string): AlbumReturnPath {
  return albumReturnPath({ returnTo: `/${search}` });
}

export function libraryReturnPath(search: string): AlbumReturnPath {
  return albumReturnPath({ returnTo: `/library${search}` });
}
