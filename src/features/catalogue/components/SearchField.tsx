export function SearchField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="search-field">
      <label htmlFor="album-search">Search the archive</label>
      <div className="search-control">
        <input
          id="album-search"
          type="search"
          placeholder="Album or artist…"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
    </div>
  );
}
