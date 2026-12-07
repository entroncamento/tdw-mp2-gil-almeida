import type { Album, AlbumId } from "../../types/album";
import type { AlbumScope, ExploreSort } from "../../types/filters";
import { ALBUMS_PER_PAGE, paginateAlbums, selectAlbums } from "./catalogue";
import { spineEditorialAlbums, type EditorialAlbum } from "./spineEditorialAlbums";

export const registrySource = "https://www.loc.gov/programs/national-recording-preservation-board/recording-registry/registry-by-induction-years/";

// Library of Congress National Recording Registry: newest class first, published
// order within each class. Only music albums matched by title and credited artist
// to official MusicBrainz release groups are included. No audio or artwork is imported.
const registryAlbums: readonly (readonly [EditorialAlbum, inductionYear: number, live?: true])[] = [
  [["8bbec9cc-ba01-4a8e-b9cc-4843654f0ac2", "The Blues and the Abstract Truth", "Oliver Nelson", 1961], 2026],
  [["38671d62-32bd-399d-abbd-0f685c2fd4a3", "Modern Sounds in Country and Western Music", "Ray Charles", 1962], 2026],
  [["8b64edc9-1a59-3840-8b12-85a4e19cf48a", "Beauty and the Beat", "The Go-Go’s", 1981], 2026],
  [["ee31030f-a226-309b-b29c-3b51deb771df", "Texas Flood", "Stevie Ray Vaughan and Double Trouble", 1983], 2026],
  [["2f35fb12-df3a-3654-983e-f93d3aaf43e3", "Rumor Has It", "Reba McEntire", 1990], 2026],
  [["52e8f16b-c369-398c-a77f-60665aed426e", "The Wheel", "Rosanne Cash", 1993], 2026],
  [["c7b245c9-8099-32ea-af95-893acedde2cf", "Weezer", "Weezer", 1994], 2026],
  [["4d9ec1c2-58ec-48a4-aa0a-916718adead0", "1989", "Taylor Swift", 2014], 2026],
  [["1eeb1e2c-ae11-3b2e-80fc-22233f0ca648", "Chicago Transit Authority", "Chicago Transit Authority", 1969], 2025],
  [["a9e30282-5b37-3f92-b897-b9659a1a312b", "Bitches Brew", "Miles Davis", 1970], 2025],
  [["516d4629-7bf3-3ac3-907a-ed9a022db840", "The Köln Concert", "Keith Jarrett", 1975], 2025, true],
  [["a738bdf1-f610-30aa-9ae7-9a4f90d6f2d7", "Tracy Chapman", "Tracy Chapman", 1988], 2025],
  [["49acb129-7958-3132-988c-bb85955b1c3c", "My Life", "Mary J. Blige", 1994], 2025],
  [["316c41bf-257d-35e9-9a2e-5c3895149772", "Our American Journey", "Chanticleer", 2002], 2025],
  [["6eac2e57-ee50-36f8-b0c4-c4c847a2c098", "Back to Black", "Amy Winehouse", 2006], 2025],
  [["24d2fedc-7976-3b88-bb91-b49a05f26e55", "The Sidewinder", "Lee Morgan", 1964], 2024],
  [["36172f3d-9b55-37f1-9fd4-0cbd2f3af0ce", "The Cars", "The Cars", 1978], 2024],
  [["314cffd4-daa5-3337-85e5-e54165a96113", "Dookie", "Green Day", 1994], 2024],
];

const registryById = new Map(registryAlbums.map(([album, inductionYear, live]) => [album[0], { inductionYear, live }]));

export function editorialAlbumSource(id: AlbumId) {
  const inductionYear = registryById.get(String(id))?.inductionYear;
  return inductionYear ? `National Recording Registry ${inductionYear}` : "SPINE editorial";
}

// Open with SPINE's first page, then place a Registry entry after every four
// SPINE picks while keeping the Registry albums in their original relative order.
const remainingPicks = spineEditorialAlbums.slice(ALBUMS_PER_PAGE);
const picksBetweenRegistryAlbums = 4;
const albums: Album[] = [
  ...spineEditorialAlbums.slice(0, ALBUMS_PER_PAGE),
  ...registryAlbums.flatMap(([album], index) => [
    ...remainingPicks.slice(index * picksBetweenRegistryAlbums, (index + 1) * picksBetweenRegistryAlbums),
    album,
  ]),
  ...remainingPicks.slice(registryAlbums.length * picksBetweenRegistryAlbums),
].map(([id, title, artist, year]) => ({ id, title, artist, year, catalogue: "" }));

// Verified release groups can be opened even during a provider cooldown.
const knownGroups = [...albums, {
  id: "406e4a2d-d632-40bc-8119-78f895a3f3c1", title: "dont smile at me", artist: "Billie Eilish", year: 2017, catalogue: "",
}];

function matchText(value: string) {
  return value.toLowerCase().replace(/['’‘ʼ]/g, "").trim().replace(/\s+/g, " ");
}

export function knownMatches(title: string, artist: string) {
  return knownGroups.filter(album => matchText(album.title) === matchText(title) && matchText(album.artist) === matchText(artist));
}

export function knownPreview(id: string) {
  return knownGroups.find(album => album.id === id);
}

export function editorialDiscoveryPage(page: number, scope: AlbumScope, sort: ExploreSort) {
  const eligible = scope === "all" ? albums : albums.filter(album => !registryById.get(String(album.id))?.live);
  return paginateAlbums(selectAlbums(eligible, "", sort), page);
}
