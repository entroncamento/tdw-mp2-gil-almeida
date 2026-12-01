import { useState } from "react";
import { RequestErrorState } from "../../../components/content-states";
import { useAlbumReleases, useReleaseDetails } from "../../catalogue/hooks/useCatalogueQueries";
import type { ReleaseSummary } from "../../../types/album";
import { AddCollectionCopy } from "../../library/LibraryActions";
import { Tracklist } from "./Tracklist";

function editionLabel(edition: ReleaseSummary) {
  return [edition.title, edition.date, edition.country, edition.formats.join(" / "), edition.disambiguation, edition.status]
    .filter(Boolean).join(" · ");
}

function EditionTracks({ id }: { id: string }) {
  const result = useReleaseDetails(id);
  if (result.isPending) return <p className="tracklist-unavailable" role="status">Loading tracklist…</p>;
  if (result.isError) return <RequestErrorState title="Tracklist unavailable" message={result.error.message} onRetry={() => void result.refetch()} />;
  const edition = result.data;
  return <>
    <dl className="metadata-list edition-metadata">
      <div><dt>Edition date</dt><dd>{edition.date || "Unknown"}</dd></div>
      <div><dt>Country</dt><dd>{edition.country || "Unknown"}</dd></div>
      <div><dt>Format</dt><dd>{edition.formats.join(" / ") || "Unknown"}</dd></div>
      <div><dt>Label</dt><dd>{edition.labels.join(", ") || "Unknown"}</dd></div>
      <div><dt>Catalogue no.</dt><dd>{edition.catalogueNumbers.join(", ") || "Unknown"}</dd></div>
    </dl>
    {edition.media.length ? edition.media.map((medium, index) => (
      <Tracklist key={index} tracks={medium.tracks} heading={edition.media.length > 1 ? `Medium ${medium.position}${medium.format ? ` · ${medium.format}` : ""}${medium.title ? ` · ${medium.title}` : ""}` : "Tracklist"} />
    )) : <Tracklist tracks={[]} />}
  </>;
}

export function AlbumEditions({ groupId }: { groupId: string }) {
  const [offsets, setOffsets] = useState([0]);
  const offset = offsets[offsets.length - 1];
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const result = useAlbumReleases(groupId, offset);
  const items = result.data?.items ?? [];
  const selected = items.find((item) => item.id === selectedId) ?? items[0];
  function nextPage(next: number) { setSelectedId(null); setOffsets((history) => [...history, next]); }
  function previousPage() { setSelectedId(null); setOffsets((history) => history.length > 1 ? history.slice(0, -1) : history); }

  return <section className="tracklist-section" aria-labelledby="edition-heading">
    <div className="detail-section-heading"><h2 id="edition-heading">Editions</h2>{result.data && <span>{result.data.total.toLocaleString("en-GB")} editions</span>}</div>
    {result.isPending ? <p className="tracklist-unavailable" role="status">Loading editions…</p> : result.isError ? (
      <RequestErrorState title="Editions unavailable" message={result.error.message} onRetry={() => void result.refetch()} />
    ) : <>
      {selected ? <label className="edition-picker">
        <span>Choose an edition</span>
        <select value={selected.id} onChange={(event) => setSelectedId(event.currentTarget.value)}>
          {items.map((edition) => <option key={edition.id} value={edition.id}>{editionLabel(edition)}</option>)}
        </select>
      </label> : <p className="tracklist-unavailable">No editions found on this page.</p>}
      {(offset > 0 || result.data.nextOffset !== null) && <div className="edition-pagination">
        <button type="button" disabled={offset === 0} onClick={previousPage}>Previous</button>
        <span>{items.length ? `${offset + 1}–${offset + items.length}` : "0"} of {result.data.total.toLocaleString("en-GB")}</span>
        <button type="button" disabled={result.data.nextOffset === null} onClick={() => { if (result.data.nextOffset !== null) nextPage(result.data.nextOffset); }}>Next</button>
      </div>}
      {selected && <><AddCollectionCopy mbid={selected.id} /><EditionTracks key={selected.id} id={selected.id} /></>}
    </>}
  </section>;
}
