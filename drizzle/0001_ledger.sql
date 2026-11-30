CREATE TABLE IF NOT EXISTS workspaces (
  owner TEXT PRIMARY KEY,
  revision INTEGER NOT NULL DEFAULT 0,
  write_token TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS records (
  owner TEXT NOT NULL REFERENCES workspaces(owner) ON DELETE CASCADE,
  collection TEXT NOT NULL,
  id TEXT NOT NULL,
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  PRIMARY KEY(owner, collection, id)
);
