import { useQuery } from "@tanstack/react-query";
import { Link, Navigate, useLocation, useSearchParams } from "react-router-dom";
import { resolveDiscoveryAlbum } from "../features/catalogue/services/discoverySearch";
import { albumReturnPath } from "../types/navigation";

export function DiscoveryMatchPage() {
  const [params] = useSearchParams();
  const { state } = useLocation();
  const title = params.get("title") ?? "";
  const artist = params.get("artist") ?? "";
  const back = albumReturnPath(state);
  const match = useQuery({
    queryKey: ["discovery-match", title, artist],
    queryFn: ({ signal }) => resolveDiscoveryAlbum(title, artist, signal),
    enabled: Boolean(title && artist), retry: false, staleTime: 300_000,
  });
  function detailState(id: string) {
    const card = state?.previewAlbum;
    const cover = card?.title === title && card?.artist === artist ? card.discoveryCover : undefined;
    return { returnTo: back, previewAlbum: { id, title, artist, year: null, catalogue: "", discoveryCover: cover } };
  }
  const choices = match.data?.matches ?? [];
  if (choices.length === 1 && !match.data?.partial) {
    return <Navigate replace to={`/albums/${choices[0].id}`} state={detailState(choices[0].id)} />;
  }
  return <main className="shell content-state">
    <Link to={back}>← Back to Explore</Link><h1>{title || "Album lookup"}</h1><p>{artist}</p>
    {!title || !artist ? <p>Missing album or artist.</p> : match.isError ? <>
      <p>The album catalogue is temporarily unavailable.</p><button onClick={() => void match.refetch()}>Retry</button>
    </> : match.isPending ? <p role="status">Finding the MusicBrainz album…</p> : choices.length ? <>
      <p>Choose the matching MusicBrainz album.</p>
      {choices.map(m => <p key={m.id}><Link to={`/albums/${m.id}`} state={detailState(m.id)}>{m.title} · {m.date || m.id}</Link></p>)}
    </> : <p>No verified MusicBrainz match for this artist and title.</p>}
  </main>;
}
