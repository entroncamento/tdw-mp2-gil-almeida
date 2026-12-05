import { afterEach, expect, it, vi } from "vitest";
import { buildProfileAlbumQuery } from "../features/catalogue/services/musicbrainz";
import { readProfileDraft, storeProfileDraft, type ProfileDraft } from "../features/profile/profileDraft";

afterEach(() => vi.unstubAllGlobals());

it("lets each word match the title or the artist in the same catalogue query", () => {
  const expression = buildProfileAlbumQuery("mezzanine massive attack");
  expect(expression).toContain('(releasegroup:"mezzanine" OR artist:"mezzanine") AND (releasegroup:"massive" OR artist:"massive") AND (releasegroup:"attack" OR artist:"attack")');
  expect(buildProfileAlbumQuery("A$AP Rocky")).toContain('artist:"A$AP Rocky"^4');
  expect(buildProfileAlbumQuery("a ".repeat(60)).length).toBeLessThanOrEqual(500);
});

it("restores the account's unsaved avatar, albums and picker after navigation", () => {
  const entries = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => { entries.set(key, value); },
    removeItem: (key: string) => { entries.delete(key); },
  });
  const draft: ProfileDraft = {
    avatar: "waveform", bio: "Draft", choosing: true, query: "Massive Attack", searchText: "Mezzanine Massive Attack", page: 2,
    featured: [{ id: "b1019132-ba70-360c-b314-6b58521a812b", title: "O Monstro Precisa de Amigos", artist: "Ornatos Violeta", year: 1999, catalogue: "" }],
  };

  storeProfileDraft(1, draft);
  expect(readProfileDraft(1)).toEqual(draft);
  expect(readProfileDraft(2)).toBeNull();
  storeProfileDraft(1, null);
  expect(readProfileDraft(1)).toBeNull();
});
