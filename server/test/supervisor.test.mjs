import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createServer } from "node:net";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

function git(directory, ...args) {
  return execFileSync("git", args, { cwd: directory, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function makeVersion(directory, marker, { brokenBuild = false, brokenStartup = false } = {}) {
  mkdirSync(join(directory, "server"), { recursive: true });
  mkdirSync(join(directory, "dist"), { recursive: true });
  writeFileSync(join(directory, "dist/index.html"), marker);
  const script = brokenStartup ? "process.exit(1);" : `
    import { createServer } from "node:http";
    import { readFileSync } from "node:fs";
    const server = createServer((_req, res) => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ok:true,revision:process.env.WISHLIST_REVISION,marker:${JSON.stringify(marker)},data:readFileSync(process.env.DATABASE_PATH,"utf8")}));
    });
    server.listen(Number(process.env.PORT),"127.0.0.1");
    process.on("SIGTERM", () => server.close());
  `;
  writeFileSync(join(directory, "server/index.mjs"), script);
  const manifest = {
    name: "wishlist-updater-fixture", version: "1.0.0", private: true, type: "module",
    scripts: {
      build: brokenBuild ? 'node -e "process.exit(1)"' : 'node -e "process.exit(0)"',
      test: 'node -e "process.exit(0)"',
    },
  };
  writeFileSync(join(directory, "package.json"), JSON.stringify(manifest));
  writeFileSync(join(directory, "package-lock.json"), JSON.stringify({
    name: manifest.name, version: manifest.version, lockfileVersion: 3, requires: true,
    packages: { "": { name: manifest.name, version: manifest.version } },
  }));
}

function commitVersion(repo, marker, options = {}) {
  makeVersion(repo, marker, options);
  git(repo, "add", ".");
  git(repo, "commit", "-m", marker);
  return git(repo, "rev-parse", "HEAD");
}

async function freePort() {
  const listener = createServer();
  await new Promise((resolve, reject) => listener.listen(0, "127.0.0.1", resolve).once("error", reject));
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  return port;
}

async function until(check, message, timeout = 35000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await delay(200);
  }
  throw new Error(message);
}

test("supervisor updates to healthy commits, skips broken builds, rolls back failed startup and retains the database", { timeout: 90000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), "wishlist-supervisor-test-"));
  const base = join(root, "base");
  const repo = join(root, "repo");
  const releases = join(root, "releases");
  const database = join(root, "persistent.sqlite");
  mkdirSync(base);
  mkdirSync(repo);
  writeFileSync(database, "existing gift records");
  makeVersion(base, "baseline");
  git(repo, "init", "-b", "main");
  git(repo, "config", "user.name", "Test Fixture");
  git(repo, "config", "user.email", "fixture@example.invalid");
  const first = commitVersion(repo, "first release");
  const port = await freePort();
  const child = spawn(process.execPath, [resolve("server/supervisor.mjs")], {
    cwd: base,
    env: {
      ...process.env, APP_DIR: base, RELEASES_DIR: releases,
      UPDATE_REPOSITORY: pathToFileURL(repo).href, UPDATE_BRANCH: "main",
      AUTO_UPDATE: "true", UPDATE_INTERVAL: "1", UPDATE_INITIAL_DELAY: "1",
      HEALTH_TIMEOUT_SECONDS: "3", PORT: String(port), DATABASE_PATH: database,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let logs = "";
  child.stdout.on("data", chunk => { logs += chunk; });
  child.stderr.on("data", chunk => { logs += chunk; });
  const exited = new Promise(resolve => child.once("close", resolve));

  async function health() {
    try {
      const response = await fetch("http://127.0.0.1:" + port + "/api/health", { signal: AbortSignal.timeout(1000) });
      return await response.json();
    } catch { return null; }
  }

  async function verifyRevision(revision, marker) {
    const result = await until(async () => {
      const info = await health();
      return info?.revision === revision && info.marker === marker ? info : null;
    }, "Expected revision " + marker);
    assert.equal(result.data, "existing gift records");
  }

  try {
    await verifyRevision(first, "first release");
    const updated = commitVersion(repo, "second release");
    await verifyRevision(updated, "second release");
    const badBuild = commitVersion(repo, "bad build", { brokenBuild: true });
    await until(() => logs.includes("Preparing " + badBuild.slice(0,10)) && logs.slice(logs.lastIndexOf("Preparing " + badBuild.slice(0,10))).includes("Update skipped:"), "Expected build failure");
    assert.equal((await health()).revision, updated);
    const badStartup = commitVersion(repo, "bad startup", { brokenStartup: true });
    await until(() => logs.includes("Switching to " + badStartup.slice(0,10)) && logs.includes("Restoring " + updated), "Expected startup rollback");
    await verifyRevision(updated, "second release");
    const recovered = commitVersion(repo, "recovered release");
    await verifyRevision(recovered, "recovered release");
    await until(() => readFileSync(join(releases, "active-revision"), "utf8").trim() === recovered, "Expected healthy release to be saved");
    assert.equal(readFileSync(database, "utf8"), "existing gift records");
  } catch (error) {
    throw new Error(error.message + "\n" + logs, { cause: error });
  } finally {
    child.kill("SIGTERM");
    const finished = await Promise.race([exited.then(() => true), delay(12000, false, { ref: false })]);
    if (!finished) { child.kill("SIGKILL"); await exited; }
    rmSync(root, { recursive: true, force: true });
  }
});
