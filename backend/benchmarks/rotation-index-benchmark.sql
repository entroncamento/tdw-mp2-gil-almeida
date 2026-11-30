\set ON_ERROR_STOP on
\pset pager off

-- Run only against the dedicated benchmark database.
DO $$
BEGIN
    IF current_database() <> 'rotation_benchmark' THEN
        RAISE EXCEPTION 'This script requires rotation_benchmark';
    END IF;
END;
$$;

-- All experimental tables and indexes are rolled back at the end.
-- The original albums_bench table is not modified.
BEGIN;

CREATE TABLE rotation_index_lab (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    artist_id bigint NOT NULL,
    title varchar(255) NOT NULL,
    release_year integer NOT NULL
);

INSERT INTO rotation_index_lab (artist_id, title, release_year)
SELECT ((n - 1) % 1000) + 1, 'Album ' || n,
       1950 + (((n - 1) / 1000) % 75)
FROM generate_series(1, 100000) AS n;
ANALYZE rotation_index_lab;

\echo 'A: no secondary index (repeat three times)'
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM rotation_index_lab WHERE artist_id = 42;
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM rotation_index_lab WHERE artist_id = 42;
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM rotation_index_lab WHERE artist_id = 42;

CREATE INDEX rotation_lab_artist_idx ON rotation_index_lab (artist_id);
\echo 'B: simple index (repeat three times)'
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM rotation_index_lab WHERE artist_id = 42;
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM rotation_index_lab WHERE artist_id = 42;
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM rotation_index_lab WHERE artist_id = 42;

\echo 'C: low selectivity'
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM rotation_index_lab WHERE artist_id <= 900;

\echo 'D1: ordered top 10 with simple index'
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM rotation_index_lab WHERE artist_id = 42 ORDER BY release_year DESC LIMIT 10;
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM rotation_index_lab WHERE artist_id = 42 ORDER BY release_year DESC LIMIT 10;
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM rotation_index_lab WHERE artist_id = 42 ORDER BY release_year DESC LIMIT 10;

CREATE INDEX rotation_lab_artist_year_idx ON rotation_index_lab (artist_id, release_year DESC);
\echo 'D2: ordered top 10 with composite index'
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM rotation_index_lab WHERE artist_id = 42 ORDER BY release_year DESC LIMIT 10;
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM rotation_index_lab WHERE artist_id = 42 ORDER BY release_year DESC LIMIT 10;
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM rotation_index_lab WHERE artist_id = 42 ORDER BY release_year DESC LIMIT 10;

\echo 'E: filter on the second index column only'
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM rotation_index_lab WHERE release_year = 2007;

\echo 'F: storage'
SELECT pg_size_pretty(pg_relation_size('rotation_index_lab')) AS table_size,
       pg_size_pretty(pg_indexes_size('rotation_index_lab')) AS indexes_size,
       pg_size_pretty(pg_total_relation_size('rotation_index_lab')) AS total_size;
SELECT indexrelid::regclass AS index_name, pg_size_pretty(pg_relation_size(indexrelid)) AS size
FROM pg_index WHERE indrelid = 'rotation_index_lab'::regclass ORDER BY indexrelid;

-- Equal starting datasets, one table with only PK, the other with two additional indexes.
CREATE TABLE rotation_write_base (LIKE rotation_index_lab INCLUDING DEFAULTS INCLUDING IDENTITY);
ALTER TABLE rotation_write_base ADD PRIMARY KEY (id);
CREATE TABLE rotation_write_indexed (LIKE rotation_write_base INCLUDING ALL);

INSERT INTO rotation_write_base (artist_id, title, release_year)
SELECT artist_id, title, release_year FROM rotation_index_lab ORDER BY id;
INSERT INTO rotation_write_indexed (artist_id, title, release_year)
SELECT artist_id, title, release_year FROM rotation_index_lab ORDER BY id;
CREATE INDEX rotation_write_artist_idx ON rotation_write_indexed (artist_id);
CREATE INDEX rotation_write_artist_year_idx ON rotation_write_indexed (artist_id, release_year DESC);

\echo 'G1: 10,000 inserts, primary key only'
EXPLAIN (ANALYZE, BUFFERS, WAL)
INSERT INTO rotation_write_base (artist_id, title, release_year)
SELECT ((n - 1) % 1000) + 1, 'Album ' || n,
       1950 + (((n - 1) / 1000) % 75)
FROM generate_series(100001, 110000) AS n;

\echo 'G2: 10,000 inserts, primary key and two secondary indexes'
EXPLAIN (ANALYZE, BUFFERS, WAL)
INSERT INTO rotation_write_indexed (artist_id, title, release_year)
SELECT ((n - 1) % 1000) + 1, 'Album ' || n,
       1950 + (((n - 1) / 1000) % 75)
FROM generate_series(100001, 110000) AS n;

SELECT (SELECT count(*) FROM rotation_write_base) AS base_rows,
       (SELECT count(*) FROM rotation_write_indexed) AS indexed_rows;

ROLLBACK;
\echo 'Benchmark complete; experimental tables rolled back.'
