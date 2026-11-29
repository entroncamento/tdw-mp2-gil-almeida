import { Link } from "react-router-dom";

export function NotFoundPage({ message = "This page does not exist." }: { message?: string }) {
  return (
    <main className="shell page-intro">
      <p className="eyebrow">ERROR / 404</p>
      <h1>Not found</h1>
      <p className="intro-copy">{message}</p>
      <Link to="/" className="not-found-link">Return to Explore</Link>
    </main>
  );
}
