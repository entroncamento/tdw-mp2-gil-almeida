export function Pagination() {
  return (
    <nav className="pagination" aria-label="Album results pages">
      <button type="button" disabled>
        Previous
      </button>
      <div className="page-numbers">
        <a href="#" aria-current="page">
          1
        </a>
        <a href="#">2</a>
        <a href="#">3</a>
        <span aria-hidden="true">…</span>
        <a href="#">48</a>
      </div>
      <button type="button">Next</button>
    </nav>
  );
}
