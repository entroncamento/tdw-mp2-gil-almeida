import { afterEach, expect, it, vi } from "vitest";
import { resolveDiscoveryAlbum } from "../features/catalogue/services/discoverySearch";
import { knownPreview } from "../features/catalogue/editorialDiscovery";

const id = "406e4a2d-d632-40bc-8119-78f895a3f3c1";
afterEach(() => vi.unstubAllGlobals());

it("opens the verified Billie Eilish EP without calling the match endpoint", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  expect((await resolveDiscoveryAlbum("Don’t Smile at Me", "BILLIE EILISH")).matches[0].id).toBe(id);
  expect(knownPreview(id)?.artist).toBe("Billie Eilish");
  expect(fetch).not.toHaveBeenCalled();
});

it.each(["Same Artist", "Other Artist"])("checks the performer on a 503 fallback (%s)", async performer => {
  const statement = (value: unknown) => [{ mainsnak: { datavalue: { value } } }];
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(new Response("", { status: 503 }))
    .mockResolvedValueOnce(Response.json({ search: [{ id: "Q1", label: "Example" }] }))
    .mockResolvedValueOnce(Response.json({ entities: { Q1: { claims: { P175: statement({ id: "Q2" }), P436: statement(id) } } } }))
    .mockResolvedValueOnce(Response.json({ entities: { Q2: { labels: { en: { value: performer } } } } })));
  const result = resolveDiscoveryAlbum("Example", "Same Artist");
  if (performer === "Same Artist") expect((await result).matches[0].id).toBe(id);
  else await expect(result).rejects.toMatchObject({ status: 503 });
});
