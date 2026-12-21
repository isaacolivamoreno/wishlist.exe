import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

export function openStore(filename) {
  if (filename !== ":memory:") mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      recovery_hash TEXT NOT NULL,
      profile TEXT NOT NULL,
      theme TEXT NOT NULL,
      published INTEGER NOT NULL DEFAULT 0,
      guest INTEGER NOT NULL DEFAULT 0,
      draft INTEGER NOT NULL DEFAULT 0,
      onboarded INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      expires INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);

    CREATE TABLE IF NOT EXISTS images (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      bytes BLOB NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS images_owner ON images(account_id);

    CREATE TABLE IF NOT EXISTS items (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      kind TEXT NOT NULL,
      category TEXT NOT NULL,
      price REAL,
      budget TEXT NOT NULL,
      description TEXT NOT NULL,
      store TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      url TEXT NOT NULL,
      image_id TEXT REFERENCES images(id) ON DELETE SET NULL,
      pin TEXT,
      priority INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS items_owner ON items(account_id, created_at);

    CREATE TABLE IF NOT EXISTS groups (
      id TEXT PRIMARY KEY,
      handle TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      owner_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS group_members (
      group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL,
      member_key TEXT NOT NULL,
      joined_at INTEGER NOT NULL,
      PRIMARY KEY (group_id, account_id),
      UNIQUE (group_id, member_key)
    );
    CREATE INDEX IF NOT EXISTS members_account ON group_members(account_id);

    CREATE TABLE IF NOT EXISTS claims (
      item_id TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
      guest_hash TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS white_elephants (
      group_id TEXT PRIMARY KEY REFERENCES groups(id) ON DELETE CASCADE,
      state TEXT NOT NULL,
      version TEXT NOT NULL,
      previous_state TEXT
    );

    CREATE TABLE IF NOT EXISTS white_elephant_players (
      id TEXT PRIMARY KEY,
      group_id TEXT NOT NULL REFERENCES white_elephants(group_id) ON DELETE CASCADE,
      account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      position INTEGER NOT NULL,
      UNIQUE (group_id, account_id)
    );

    CREATE TABLE IF NOT EXISTS secret_santas (
      id TEXT PRIMARY KEY,
      group_id TEXT NOT NULL UNIQUE REFERENCES groups(id) ON DELETE CASCADE,
      title TEXT NOT NULL DEFAULT 'Secret Santa',
      budget REAL,
      deadline TEXT NOT NULL DEFAULT '',
      message TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'drawn')),
      created_at INTEGER NOT NULL,
      drawn_at INTEGER,
      drawn_count INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS secret_santa_assignments (
      santa_id TEXT NOT NULL REFERENCES secret_santas(id) ON DELETE CASCADE,
      giver_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      recipient_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      PRIMARY KEY (santa_id, giver_id),
      UNIQUE (santa_id, recipient_id)
    );

    CREATE TABLE IF NOT EXISTS secret_santa_exclusions (
      santa_id TEXT NOT NULL REFERENCES secret_santas(id) ON DELETE CASCADE,
      account_a TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      account_b TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      PRIMARY KEY (santa_id, account_a, account_b)
    );
  `);
  if (!db.prepare("PRAGMA table_info(accounts)").all().some(column => column.name === "guest")) {
    db.exec("ALTER TABLE accounts ADD COLUMN guest INTEGER NOT NULL DEFAULT 0");
  }
  if (!db.prepare("PRAGMA table_info(accounts)").all().some(column => column.name === "draft")) {
    db.exec("ALTER TABLE accounts ADD COLUMN draft INTEGER NOT NULL DEFAULT 0");
  }
  if (!db.prepare("PRAGMA table_info(secret_santas)").all().some(column => column.name === "drawn_count")) {
    transaction(db, () => db.exec(`
      ALTER TABLE secret_santas ADD COLUMN drawn_count INTEGER NOT NULL DEFAULT 0;
      UPDATE secret_santas SET drawn_count = (
        SELECT COUNT(*) FROM secret_santa_assignments WHERE santa_id = secret_santas.id
      ) WHERE status = 'drawn';
    `));
  }
  for (const name of ["store", "note"]) {
    if (!db.prepare("PRAGMA table_info(items)").all().some(column=>column.name===name)) db.exec("ALTER TABLE items ADD COLUMN " + name + " TEXT NOT NULL DEFAULT ''");
  }
  if (!db.prepare("PRAGMA table_info(items)").all().some(column => column.name === "pin")) {
    db.exec("ALTER TABLE items ADD COLUMN pin TEXT");
  }
  return db;
}

export function transaction(db, fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
