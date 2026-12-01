import { describe, expect, it } from "vitest";
import { decodeLibraryPage } from "../features/library/libraryApi";
import { inspectableEdition, shelfTarget } from "../features/library/shelf";
const albumId = "6e335887-60ba-38f0-95af-fae7774336bf";
const editionId = "200f0a5a-41c4-49f3-b997-1ef5f975f060";
const album = { mbid: albumId, title: "In Rainbows", first_release_date: "2007-10-10", artists: [{ credited_name: "Radiohead", join_phrase: "" }] };
const release = { mbid: editionId, title: "In Rainbows", album, media: [{ format: "CD" }], country: "CA", release_date: "2008-01-01", disambiguation: "", labels: [] };
const page = (releases: unknown[]) => ({ data: releases.map((release, i) => ({ id: i+1, release, created_at: "2026-11-30T12:00:00Z" })), meta: { total: releases.length, limit: 25, offset: 0, next_offset: null } });
describe("Physical shelf edition inspection", () => {
  it("keeps the owned release identifier distinct from the album", () => {
    const entry = decodeLibraryPage(page([release]), "collection", 0).items[0];
    expect(entry.album.id).toBe(albumId);
    expect(entry.edition).toMatchObject({ id: editionId, date: "2008-01-01", country: "CA", formats: ["CD"] });
    expect(inspectableEdition(entry.edition)?.id).toBe(editionId);
  });
  it("retains separate copies of the same edition", () => {
    const entries = decodeLibraryPage(page([release, release]), "collection", 0).items;
    expect(entries.map(item => item.key)).toEqual(["1", "2"]);
    expect(entries.map(item => item.edition?.id)).toEqual([editionId, editionId]);
  });
  it("does not invent an edition for a missing or invalid MBID", () => {
    const entries = decodeLibraryPage(page([{ ...release, mbid: undefined }, { ...release, mbid: "invalid" }]), "collection", 0).items;
    expect(entries.every(item => !inspectableEdition(item.edition))).toBe(true);
  });
  it("does not represent vinyl, digital or mixed-format releases as a CD case", () => {
    for (const media of [[{format:"12\" Vinyl"}], [{format:"Digital Media"}], [{format:"CD"},{format:"DVD"}], []]) {
      expect(inspectableEdition(decodeLibraryPage(page([{...release,media}]), "collection",0).items[0].edition)).toBeUndefined();
    }
  });
  it("normalizes the exact edition identifier and permits a single CD format", () => {
    const entry = decodeLibraryPage(page([{...release,mbid:editionId.toUpperCase(),media:[{format:"CD"},{format:"CD"}]}]), "collection",0).items[0];
    expect(inspectableEdition(entry.edition)?.id).toBe(editionId);
  });
  it("keeps keyboard selection within this page", () => {
    expect(shelfTarget(0,3,"ArrowLeft")).toBeNull();
    expect(shelfTarget(0,3,"ArrowRight")).toBe(1);
    expect(shelfTarget(2,3,"ArrowRight")).toBeNull();
    expect(shelfTarget(2,3,"Home")).toBe(0);
    expect(shelfTarget(0,3,"End")).toBe(2);
    expect(shelfTarget(0,0,"End")).toBeNull();
    expect(shelfTarget(0,3,"Enter")).toBeNull();
  });
});
