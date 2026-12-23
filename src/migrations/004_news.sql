-- News shown at the end of the public home page and on #/news. The cover is stored here so the database backup includes it.
CREATE TABLE news (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  published_on TEXT NOT NULL,                       -- YYYY-MM-DD, a future date keeps the item hidden until then
  active INTEGER NOT NULL DEFAULT 1,
  image BLOB,
  image_type TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX idx_news_published ON news(active, published_on);
