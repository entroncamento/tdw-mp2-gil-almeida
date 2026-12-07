import { ActionDialog } from "../../../components/ui/ActionDialog";
import { useEffect, useState } from "react";
import { CatalogueRequestError } from "../../catalogue/components/CatalogueRequestError";
import { useAlbumReleases, useReleaseDetails } from "../../catalogue/hooks/useCatalogueQueries";
import type { ReleaseSummary } from "../../../types/album";
import { AddCollectionCopy } from "../../library/LibraryActions";
import { Tracklist } from "./Tracklist";
import { preferredEdition, resolveEdition } from "../preferredEdition";
import { supportsPhysicalModel } from "../physicalEdition";

function editionLabel(edition: ReleaseSummary) {
  return [edition.title, edition.date, edition.country, edition.formats.join(" / "), edition.disambiguation, edition.status]
    .filter(Boolean).join(" · ");
}

function EditionTracks({ id }: { id: string }) {
  const result = useReleaseDetails(id);
  if (result.isPending) return <p className="tracklist-unavailable" role="status">Loading tracklist…</p>;
  if (result.isError) return <CatalogueRequestError title="Tracklist unavailable" error={result.error} updatedAt={result.errorUpdatedAt} fetching={result.isFetching} onRetry={() => void result.refetch()} />;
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

export function AlbumEditions({ groupId, albumTitle, albumYear, onEditionChange, onManualEditionChange, initialEdition, requireMatchingEdition = false, chooseEdition = false }: {
  groupId: string; albumTitle: string; albumYear: number | null;
  initialEdition?: string;
  requireMatchingEdition?: boolean;
  chooseEdition?: boolean;
  onEditionChange: (edition: ReleaseSummary | null) => void;
  onManualEditionChange: (edition: ReleaseSummary) => void;
}) {
  const [offsets, setOffsets] = useState([0]);
  const offset = offsets[offsets.length - 1];
  const [compareId, setCompareId] = useState("");
  const [comparing, setComparing] = useState(false);
  const [picking,setPicking] = useState(chooseEdition);
  const [useOwnedEdition, setUseOwnedEdition] = useState(Boolean(initialEdition));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const result = useAlbumReleases(groupId, offset);
  const owned = useReleaseDetails(initialEdition ?? "", useOwnedEdition);
  const items = result.data?.items ?? [];
  const suggested = preferredEdition(items, albumTitle, albumYear);
  const matchingEdition = owned.data && (!requireMatchingEdition || owned.data.albumId === groupId) ? owned.data : undefined;
  const selected = (useOwnedEdition ? matchingEdition : undefined) ?? resolveEdition(items, selectedId, albumTitle, albumYear);
  useEffect(() => { onEditionChange(selected ?? null); }, [selected, onEditionChange]);
  function selectEdition(item: ReleaseSummary) {
    setUseOwnedEdition(false);
    setSelectedId(item.id);
    setPicking(false);
    if (supportsPhysicalModel(item)) onManualEditionChange(item);
  }
  function nextPage(next: number) { setUseOwnedEdition(false); setCompareId(""); setSelectedId(null); setOffsets((history) => [...history, next]); }
  function previousPage() { setUseOwnedEdition(false); setCompareId(""); setSelectedId(null); setOffsets((history) => history.length > 1 ? history.slice(0, -1) : history); }

  return <section className="tracklist-section" aria-labelledby="edition-heading">
    <div className="detail-section-heading"><h2 id="edition-heading">Editions</h2>{result.data && <span>{result.data.total.toLocaleString("en-GB")} editions</span>}</div>
    {useOwnedEdition && (owned.isError || (owned.isSuccess && !matchingEdition)) && <p role="status">Could not load the owned edition. Showing an available edition instead.</p>}
    {(!selected && result.isPending) || (useOwnedEdition && owned.isPending) ? <p className="tracklist-unavailable" role="status">Loading editions…</p> : result.isError && !selected ? (
      <CatalogueRequestError title="Editions unavailable" error={result.error} updatedAt={result.errorUpdatedAt} fetching={result.isFetching} onRetry={() => void result.refetch()} />
    ) : <>
      {selected ? <>
        <button type="button" className="edition-choice" disabled={!items.length} onClick={() => setPicking(true)} aria-label="Choose a different edition">
          <span className="edition-choice-format" aria-hidden="true">{selected.formats.join(" / ") || "?"}</span>
          <span className="edition-choice-info"><strong>{selected.title}</strong><span>{[selected.date,selected.country,selected.status].filter(Boolean).join(" · ") || "Edition details unavailable"}</span>{selected.disambiguation && <span>{selected.disambiguation}</span>}</span>
          <span className="edition-choice-tail">{selected.id===suggested?.id && <small>Suggested</small>}<span>Change ↗</span></span>
        </button>
        {picking && <ActionDialog title="Choose an edition" onClose={() => setPicking(false)}><p className="auth-note">Select an edition to use for the tracklist and collection.</p><div className="edition-choice-list">{items.map(item => <button type="button" key={item.id} className="edition-choice" aria-pressed={item.id===selected.id} onClick={() => selectEdition(item)}><span className="edition-choice-format" aria-hidden="true">{item.formats.join(" / ") || "?"}</span><span className="edition-choice-info"><strong>{item.title}</strong><span>{[item.date,item.country,item.status,item.disambiguation].filter(Boolean).join(" · ")}</span></span><span className="edition-choice-tail">{item.id===suggested?.id && <small>Suggested</small>}{item.id===selected.id && <span>Selected ✓</span>}</span></button>)}</div></ActionDialog>}
      </> : <p className="tracklist-unavailable">No editions found on this page.</p>}
      {result.data && (offset > 0 || result.data.nextOffset !== null) && <div className="edition-pagination">
        <button type="button" disabled={offset === 0} onClick={previousPage}>Previous</button>
        <span>{items.length ? `${offset + 1}–${offset + items.length}` : "0"} of {result.data.total.toLocaleString("en-GB")}</span>
        <button type="button" disabled={result.data.nextOffset === null} onClick={() => { if (result.data.nextOffset !== null) nextPage(result.data.nextOffset); }}>Next</button>
      </div>}
      {selected && items.length > 1 && <div className="archive-controls edition-compare"><button type="button" className="auth-secondary" onClick={() => { setCompareId(items.find(item => item.id !== selected.id)?.id ?? ""); setComparing(true); }}>Compare editions on this page</button>{comparing && <ActionDialog title="Compare editions" onClose={() => setComparing(false)}><label className="archive-controls">Compare with<select value={compareId} onChange={event => setCompareId(event.currentTarget.value)}>{items.filter(item => item.id !== selected.id).map(item => <option key={item.id} value={item.id}>{editionLabel(item)}</option>)}</select></label>{items.find(item => item.id === compareId) && <EditionComparison first={selected} second={items.find(item => item.id === compareId)!}/>}</ActionDialog>}</div>}
      {selected && <><AddCollectionCopy mbid={selected.id} editionLabel={editionLabel(selected)} />
        {supportsPhysicalModel(selected) && <button className="text-action" type="button" onClick={() => onManualEditionChange(selected)}>Use this edition in the 3D viewer</button>}
        <EditionTracks key={selected.id} id={selected.id} />
      </>}
    </>}
  </section>;
}

function EditionComparison({ first, second }: { first: ReleaseSummary; second: ReleaseSummary }) {
  const rows: [string, string, string][] = [
    ["Title", first.title, second.title], ["Date", first.date, second.date], ["Country", first.country, second.country],
    ["Format", first.formats.join(" / "), second.formats.join(" / ")], ["Status", first.status, second.status],
    ["Edition notes", first.disambiguation, second.disambiguation],
  ];
  return <div className="compare-scroll"><table className="compare-table"><thead><tr><th scope="col">Metadata</th><th scope="col">Selected</th><th scope="col">Alternative</th></tr></thead><tbody>{rows.map(([label, a, b]) => <tr key={label}><th scope="row">{label}</th><td>{a || "Unknown"}</td><td>{b || "Unknown"}</td></tr>)}</tbody></table><p className="auth-note">Comparison uses the available edition summaries. Open an edition to inspect its complete tracklist, label and catalogue numbers.</p></div>;
}
