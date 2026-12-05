import { useEffect, useState } from "react";
import { normaliseCatalogueQuery } from "../searchPreferences";

export function SearchField({ value, onSubmit, draftValue, onDraftChange, help = "Press Enter to search. Filters and results stay in your URL." }: {
  value: string; draftValue?: string; onDraftChange?: (value: string) => void; onSubmit: (value: string) => void; help?: string;
}) {
  // Restore the committed query on Back/Forward or command-palette navigation
  // without remounting the input and stealing keyboard focus.
  const [internalDraft, setInternalDraft] = useState(value);
  useEffect(() => setInternalDraft(value), [value]);
  const draft = draftValue ?? internalDraft;
  const setDraft = onDraftChange ?? setInternalDraft;
  return (
    <form className="search-field index-search" role="search" onSubmit={event => {
      event.preventDefault();
      const next = normaliseCatalogueQuery(draft);
      setDraft(next);
      onSubmit(next);
    }}>
      <label htmlFor="album-search">Find an album or artist</label>
      <div className="index-search-row">
        <div className="search-control">
          <svg className="index-search-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.4 15.4 5 5"/></svg>
          <input id="album-search" type="search" maxLength={120} placeholder="e.g. Radiohead, In Rainbows" value={draft} onChange={event => setDraft(event.currentTarget.value)} />
          {draft && <button className="search-clear" type="button" aria-label="Clear search and browse catalogue" onClick={() => { setDraft(""); onSubmit(""); }}>×</button>}
        </div>
        <button className="index-search-submit" type="submit">Search <span aria-hidden="true">↗</span></button>
      </div>
      <p className="index-search-help">{help}</p>
    </form>
  );
}
