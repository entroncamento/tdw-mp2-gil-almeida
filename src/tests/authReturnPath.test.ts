import { describe, expect, it } from "vitest";
import { safeReturnPath } from "../features/auth/returnPath";
describe("sign-in continuation", () => {
  it("preserves catalogue and library URLs", () => { expect(safeReturnPath("/?q=Radiohead&mode=dig")).toBe("/?q=Radiohead&mode=dig"); expect(safeReturnPath("/library?view=collection")).toBe("/library?view=collection"); });
  it("preserves album and recommendation paths", () => { expect(safeReturnPath("/albums/abc-def")).toBe("/albums/abc-def"); expect(safeReturnPath("/friends?album=abc")).toBe("/friends?album=abc"); });
  it("preserves the protected artist history and its period after authentication", () => {
    const history = "/artists/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/listening?period=30d";
    expect(safeReturnPath(history)).toBe(history);
  });
  it("rejects external, protocol-relative and malformed paths", () => { for(const value of ["https://example.com", "//example.com", "/\\example.com", "/login", "/library#foo", null, "/library?x=\nfoo"]) expect(safeReturnPath(value)).toBe("/account"); });
});
