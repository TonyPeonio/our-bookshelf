-- One deployment is one home: a single household row and exactly two readers.
CREATE TABLE household (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name TEXT NOT NULL,
  house_key TEXT NOT NULL,
  libby_url TEXT,
  rev INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE TABLE readers (
  id INTEGER PRIMARY KEY CHECK (id IN (1, 2)),
  name TEXT NOT NULL,
  ribbon TEXT NOT NULL,
  charm TEXT NOT NULL
);

-- Only a hash of each device's token is stored.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  reader_id INTEGER REFERENCES readers(id),
  created_at INTEGER NOT NULL
);

CREATE TABLE join_attempts (who TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX join_attempts_at ON join_attempts(at);

CREATE TABLE books (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  authors TEXT NOT NULL DEFAULT '',
  series TEXT,
  series_no TEXT,
  isbn TEXT,
  pages INTEGER,
  year INTEGER,
  genre TEXT,
  cover_url TEXT,
  spine TEXT,
  added_by INTEGER REFERENCES readers(id),
  added_at INTEGER NOT NULL,
  import_id TEXT,
  looked_up_at INTEGER,
  removed_at INTEGER
);
CREATE INDEX books_isbn ON books(isbn);
CREATE INDEX books_import ON books(import_id);

-- Where a book can be found: home, libby, ku, kindle, or a row in a book log.
CREATE TABLE sources (
  kind TEXT NOT NULL,
  external_id TEXT NOT NULL,
  book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  url TEXT,
  format TEXT,
  current INTEGER NOT NULL DEFAULT 1,
  due_on TEXT,
  seen TEXT,
  PRIMARY KEY (kind, external_id)
);
CREATE INDEX sources_book ON sources(book_id);

CREATE TABLE readings (
  book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  reader_id INTEGER NOT NULL REFERENCES readers(id),
  status TEXT NOT NULL,
  started_on TEXT,
  finished_on TEXT,
  rating INTEGER,
  note TEXT,
  PRIMARY KEY (book_id, reader_id)
);

CREATE TABLE imports (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  at INTEGER NOT NULL,
  added INTEGER NOT NULL DEFAULT 0,
  updated INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE lookups (isbn TEXT PRIMARY KEY, found TEXT NOT NULL, at INTEGER NOT NULL);
