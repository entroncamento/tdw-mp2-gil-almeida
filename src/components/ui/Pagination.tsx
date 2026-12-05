import { Link } from "react-router-dom";

type PaginationProps = {
  currentPage: number;
  pageCount: number;
  pageHref: (page: number) => string;
  pageState?: (page: number) => unknown;
};

export function Pagination({ currentPage, pageCount, pageHref, pageState }: PaginationProps) {
  if (pageCount <= 1) return null;

  const pages = Array.from(new Set([1, currentPage - 1, currentPage, currentPage + 1, pageCount]))
    .filter((page) => page >= 1 && page <= pageCount)
    .sort((a, b) => a - b);

  return (
    <nav className="pagination" aria-label="Album results pages">
      {currentPage > 1 ? <Link className="page-step" to={pageHref(currentPage - 1)} state={pageState?.(currentPage - 1)}>Previous</Link>
        : <button type="button" disabled>Previous</button>}
      <div className="page-numbers">
        {pages.map((page, index) => (
          <span className="page-item" key={page}>
            {index > 0 && page - pages[index - 1] > 1 && <span aria-hidden="true">…</span>}
            <Link to={pageHref(page)} state={pageState?.(page)} aria-label={`Page ${page}`} aria-current={page === currentPage ? "page" : undefined}>
              {page}
            </Link>
          </span>
        ))}
      </div>
      {currentPage < pageCount ? <Link className="page-step" to={pageHref(currentPage + 1)} state={pageState?.(currentPage + 1)}>Next</Link>
        : <button type="button" disabled>Next</button>}
    </nav>
  );
}
