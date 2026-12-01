export function AboutPage() {
  return (
    <main className="about-page">
      <article className="shell about-content" aria-labelledby="about-title">
        <header className="about-header">
          <p className="eyebrow">ABOUT SPINE.</p>
          <h1 id="about-title">A place to remember what moved you.</h1>
          <p className="about-introduction">
            spine. is an independent music discovery and personal record archive built around
            albums, meaningful listening and recommendations between friends.
          </p>
        </header>

        <section className="about-section" aria-labelledby="purpose-heading">
          <h2 id="purpose-heading">Purpose</h2>
          <div className="about-copy">
            <p>
              spine. provides a quiet place to find records, remember what you have heard and keep
              track of the music you own. It favours considered listening over an endless stream of
              content.
            </p>
            <p>
              The archive is organised around releases and the context that makes them useful:
              artists, dates, genres, tracklists, personal history and recommendations from people
              you know.
            </p>
          </div>
        </section>

        <section className="about-section" aria-labelledby="concepts-heading">
          <h2 id="concepts-heading">Core concepts</h2>
          <ol className="concept-list">
            <li>
              <span>01</span>
              <div>
                <h3>Discovery</h3>
                <p>
                  Search albums by title or artist, with enough information to decide
                  what deserves a listen.
                </p>
              </div>
            </li>
            <li>
              <span>02</span>
              <div>
                <h3>Personal archive</h3>
                <p>
                  A personal archive for what you want to hear, what you have listened to and
                  the physical releases in your collection.
                </p>
              </div>
            </li>
            <li>
              <span>03</span>
              <div>
                <h3>Social recommendations</h3>
                <p>
                  A way to share records directly with friends and retain the human context behind each
                  recommendation.
                </p>
              </div>
            </li>
          </ol>
        </section>

        <p className="intro-copy about-mode-note">The standalone course preview uses sample personal-library data; live accounts and sharing require the connected server.</p>
        <section className="about-section project-section" aria-labelledby="project-heading">
          <h2 id="project-heading">Project information</h2>
          <dl className="project-information">
            <div>
              <dt>Project</dt>
              <dd>spine.</dd>
            </div>
            <div>
              <dt>Type</dt>
              <dd>Independent music archive</dd>
            </div>
            <div>
              <dt>Focus</dt>
              <dd>Album discovery, listening history and physical collections</dd>
            </div>
            <div>
              <dt>Principle</dt>
              <dd>Music first, interface second</dd>
            </div>
            <div>
              <dt>Catalogue</dt>
              <dd><a href="https://musicbrainz.org/">MusicBrainz</a></dd>
            </div>
            <div>
              <dt>Artwork</dt>
              <dd><a href="https://coverartarchive.org/">Cover Art Archive</a></dd>
            </div>
          </dl>
        </section>
      </article>
    </main>
  );
}
