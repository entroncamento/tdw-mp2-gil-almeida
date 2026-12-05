import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { expect, it } from "vitest";
import { AuthProvider } from "../features/auth/AuthProvider";
import { ExplorePage } from "../pages/ExplorePage";
import { committedSearch } from "../features/catalogue/searchPreferences";

function renderExplore(url: string, client = new QueryClient()) {
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <AuthProvider><ExplorePage /></AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it("renders the editorial page immediately from a cold query cache, including real album links", () => {
  const first = renderExplore("/");
  expect(first).toContain("SPINE editorial selection");
  expect(first.match(/data-record-cover=/g)).toHaveLength(10);
  expect(first).toContain('href="/albums/b1019132-ba70-360c-b314-6b58521a812b"');
  expect(first).toContain("https://coverartarchive.org/release-group/b1019132-ba70-360c-b314-6b58521a812b/front-250");
  expect(first).not.toContain("community-rating");
  expect(first).toContain("Page 10");
  const next = renderExplore("/?page=2");
  expect(next).toContain("The Blues and the Abstract Truth");
  expect(next).toContain("National Recording Registry 2026");
  expect(next).not.toContain("O Monstro Precisa de Amigos");
});

it("renders catalogue results outside the selection and returns to the editorial grid after clearing", () => {
  const client = new QueryClient();
  client.setQueryData(["catalogue", "search", "OK Computer", 1, "main", "online", "recent"], {
    items: [{ id: "b1392450-e666-3926-a536-22c65f834433", title: "OK Computer", artist: "Radiohead", year: 1997, catalogue: "" }],
    total: 1,
  });
  const params = committedSearch(new URLSearchParams(), "OK Computer");
  const results = renderExplore(`/?${params}`, client);
  expect(results).toContain("OK Computer");
  expect(results).toContain("MusicBrainz catalogue");
  expect(results).not.toContain("SPINE editorial");
  expect(renderExplore(`/?${committedSearch(params, "")}`, client)).toContain("SPINE editorial selection");
});
