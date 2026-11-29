export type Page = "Explore" | "Library" | "About";

export type AlbumReturnPath = "/" | "/library";

export function albumReturnPath(state: unknown): AlbumReturnPath {
  if (typeof state === "object" && state !== null && "returnTo" in state && state.returnTo === "/library") {
    return "/library";
  }
  return "/";
}
