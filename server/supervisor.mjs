import { spawn } from "node:child_process";
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  renameSync, rmSync, writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const appDir = resolve(process.env.APP_DIR || process.cwd());
const releasesDir = resolve(process.env.RELEASES_DIR || join(appDir, "releases"));
const repository = process.env.UPDATE_REPOSITORY || "https://github.com/isaacolivamoreno/wishlist.exe.git";
const branch = process.env.UPDATE_BRANCH || "main";
const autoUpdate = (process.env.AUTO_UPDATE || "true") === "true";
const interval = Math.max(1, Number(process.env.UPDATE_INTERVAL) || 300) * 1000;
const initialDelay = Math.max(1, Number(process.env.UPDATE_INITIAL_DELAY) || 10) * 1000;
const healthTimeout = Math.max(2, Number(process.env.HEALTH_TIMEOUT_SECONDS) || 35) * 1000;
const port = Number(process.env.PORT || 8080);
const stateFile = join(releasesDir, "active-revision");
const databasePath = resolve(appDir, process.env.DATABASE_PATH || "data/wishlist.sqlite");

let stopping = false;
let switching = false;
let server = null;
let commandProcess = null;
let updateTask = null;

const imageRelease = { directory: appDir, revision: "image" };
const isRevision = value => /^[a-f0-9]{40}$/.test(value);
const releasePath = revision => join(releasesDir, revision);
const log = message => console.log("[wishlist updater] " + message);

function locateActiveRelease() {
  try {
    const revision = readFileSync(stateFile, "utf8").trim();
    const directory = releasePath(revision);
    if (isRevision(revision) && existsSync(join(directory,"dist/index.html")) && existsSync(join(directory,"server/index.mjs"))) {
      return { directory, revision };
    }
  } catch {}
  return imageRelease;
}

function saveActiveRelease(release) {
  if (release.revision === "image") {
    rmSync(stateFile, { force: true });
    return;
  }
  const temporary = stateFile + ".tmp";
  writeFileSync(temporary, release.revision + "\n", { mode: 0o600 });
  renameSync(temporary, stateFile);
}

function launch(command, args, { cwd, env = process.env, capture = false } = {}) {
  const processHandle = spawn(command, args, { cwd, env, detached: true, stdio: ["ignore", capture ? "pipe" : "inherit", "inherit"] });
  let output = "";
  if (capture) processHandle.stdout.on("data", chunk => { output += chunk.toString(); });
  const child = { process: processHandle, exited: false };
  child.finished = new Promise(resolveFinished => {
    processHandle.once("error", error => {
      child.exited = true;
      resolveFinished({ error, output });
    });
    processHandle.once("close", (code, signal) => {
      child.exited = true;
      resolveFinished({ code, signal, output });
    });
  });
  return child;
}

function signalChild(child, signal) {
  if (!child || child.exited || !child.process.pid) return;
  try {
    // npm and other build tools may spawn children. Terminate the entire
    // process group so a shutdown cannot leave a build running.
    process.kill(-child.process.pid, signal);
  } catch (error) {
    if (error.code !== "ESRCH") throw error;
  }
}

async function terminate(child) {
  if (!child || child.exited) return;
  signalChild(child, "SIGTERM");
  const result = await Promise.race([
    child.finished.then(() => true),
    delay(10000, false, { ref: false }),
  ]);
  if (!result) {
    signalChild(child, "SIGKILL");
    await child.finished;
  }
}

function buildEnvironment(directory) {
  // Builds and tests have no reason to receive the active OAuth credentials
  // or operate on the production SQLite database.
  const env = { ...process.env };
  delete env.PINTEREST_CLIENT_ID;
  delete env.PINTEREST_CLIENT_SECRET;
  return {
    ...env, NODE_ENV: "development", APP_ORIGIN: "http://localhost:5173",
    DATABASE_PATH: join(directory, "update-test.sqlite"),
    HOST: "127.0.0.1", PORT: "0", AUTO_UPDATE: "false",
    GIT_TERMINAL_PROMPT: "0",
  };
}

async function run(command, args, { cwd = appDir, env = buildEnvironment(cwd), capture = false, timeout = 180000 } = {}) {
  if (stopping) throw new Error("Shutdown in progress");
  const child = launch(command, args, { cwd, env, capture });
  commandProcess = child;
  let expired = false;
  const timer = setTimeout(() => {
    expired = true;
    terminate(child).catch(error => log("Could not stop timed-out subprocess: " + error.message));
  }, timeout);
  try {
    const result = await child.finished;
    if (expired) throw new Error(command + " timed out");
    if (result.error) throw result.error;
    if (result.code !== 0) throw new Error(command + " exited with " + (result.code ?? result.signal));
    return result.output.trim();
  } finally {
    clearTimeout(timer);
    if (commandProcess === child) commandProcess = null;
  }
}

function startServer(release) {
  log("Starting " + release.revision);
  return launch(process.execPath, ["server/index.mjs"], {
    cwd: release.directory,
    env: { ...process.env, DATABASE_PATH: databasePath, WISHLIST_REVISION: release.revision },
  });
}

async function healthy(child, revision) {
  const deadline = Date.now() + healthTimeout;
  while (!stopping && !child.exited && Date.now() < deadline) {
    try {
      const response = await fetch("http://127.0.0.1:" + port + "/api/health", { signal: AbortSignal.timeout(1500) });
      const body = response.ok ? await response.json() : {};
      if (!child.exited && body.ok === true && body.revision === revision) return true;
    } catch {}
    await delay(350);
  }
  return false;
}

function cleanReleases(keep) {
  const retained = new Set(keep.map(release => release.revision));
  for (const entry of readdirSync(releasesDir, { withFileTypes: true })) {
    if (entry.isDirectory() && (entry.name.startsWith(".candidate-") || isRevision(entry.name)) && !retained.has(entry.name)) {
      rmSync(join(releasesDir, entry.name), { recursive: true, force: true });
    }
  }
}

async function buildLatest(active) {
  const ref = "refs/heads/" + branch;
  const remote = await run("git", ["ls-remote", "--exit-code", "--refs", repository, ref], { capture: true, timeout: 30000 });
  const revision = remote.split(/\s+/)[0];
  if (!isRevision(revision)) throw new Error("GitHub did not return a valid revision");
  if (revision === active.revision) return null;

  const candidate = mkdtempSync(join(releasesDir, ".candidate-"));
  try {
    log("Preparing " + revision.slice(0, 10));
    await run("git", ["clone", "--quiet", "--depth", "1", "--single-branch", "--branch", branch, "--", repository, candidate], { timeout: 120000 });
    const actual = await run("git", ["rev-parse", "HEAD"], { cwd: candidate, capture: true });
    if (!isRevision(actual)) throw new Error("Could not identify the candidate revision");
    if (actual === active.revision) return null;
    await run("npm", ["ci", "--include=dev", "--no-audit", "--no-fund"], { cwd: candidate, timeout: 600000 });
    await run("npm", ["run", "build"], { cwd: candidate });
    await run("npm", ["test"], { cwd: candidate });
    if (!existsSync(join(candidate, "dist/index.html"))) throw new Error("Build is missing the website");
    if (stopping) return null;
    const directory = releasePath(actual);
    // A previous, unused copy of the same revision can be replaced. The
    // active release is never touched.
    rmSync(directory, { recursive: true, force: true });
    renameSync(candidate, directory);
    return { directory, revision: actual };
  } finally {
    rmSync(candidate, { recursive: true, force: true });
  }
}

async function main() {
  if (autoUpdate) {
    mkdirSync(releasesDir, { recursive: true });
    log("Watching " + branch + " every " + interval / 1000 + " seconds.");
  } else {
    log("Automatic updates are disabled.");
  }

  let active = locateActiveRelease();
  server = startServer(active);
  if (!await healthy(server, active.revision)) {
    await terminate(server);
    if (stopping) return;
    if (active.revision === "image") throw new Error("The image could not start a healthy server");
    log("Saved release failed to start; returning to the image.");
    active = imageRelease;
    saveActiveRelease(active);
    server = startServer(active);
    if (!await healthy(server, active.revision)) throw new Error("The image could not start a healthy server");
  }

  async function checkUpdate() {
    const candidate = await buildLatest(active);
    if (!candidate || stopping) return;
    const previous = active;
    switching = true;
    try {
      log("Build and tests passed. Switching to " + candidate.revision.slice(0, 10));
      await terminate(server);
      if (stopping) return;
      server = startServer(candidate);
      if (!await healthy(server, candidate.revision)) throw new Error("New release failed its health check");
      saveActiveRelease(candidate);
      active = candidate;
      log("Now serving " + active.revision);
      try { cleanReleases([active, previous]); }
      catch (error) { log("Could not clean old releases: " + error.message); }
    } catch (error) {
      log(error.message + ". Restoring " + previous.revision);
      await terminate(server);
      active = previous;
      if (!stopping) {
        server = startServer(active);
        if (!await healthy(server, active.revision)) log("Previous server is restarting.");
      }
      rmSync(candidate.directory, { recursive: true, force: true });
    } finally {
      switching = false;
    }
  }

  let nextUpdate = Date.now() + initialDelay;
  while (!stopping) {
    if (!switching && server.exited) {
      log("Server exited; restarting the current release.");
      await delay(1000);
      if (stopping || switching || !server.exited) continue;
      server = startServer(active);
    }
    if (autoUpdate && !updateTask && Date.now() >= nextUpdate) {
      updateTask = checkUpdate()
        .catch(error => log("Update skipped: " + error.message + ". Keeping the running release."))
        .finally(() => { updateTask = null; nextUpdate = Date.now() + interval; });
    }
    await delay(1000);
  }
}

function requestShutdown() {
  if (stopping) return;
  stopping = true;
  log("Stopping.");
  signalChild(commandProcess, "SIGTERM");
}
process.on("SIGTERM", requestShutdown);
process.on("SIGINT", requestShutdown);

try {
  await main();
} catch (error) {
  log(error.message);
  process.exitCode = 1;
} finally {
  stopping = true;
  await terminate(commandProcess);
  if (updateTask) await updateTask;
  await terminate(server);
}
