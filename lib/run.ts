// Shared helpers: the client, the run folder, stamping, locking and redaction.
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import WebSocket from "ws";
import { HarnessRuntime } from "@digitalocean/dots/harness-runtime";

export const ROOT = new URL("..", import.meta.url).pathname;
export const SDK_VERSION: string = JSON.parse(
  readFileSync(join(ROOT, "node_modules/@digitalocean/dots/package.json"), "utf8"),
).version;

// Every session this repo creates starts with this name, so sweep.ts can find leftovers.
export const NAME_PREFIX = "dd-sandbox-agent";
export const REPO_URL = process.env.TARGET_REPO ?? "https://github.com/The-DevOps-Daily/do-sandbox-coding-agent";

export function client(): HarnessRuntime {
  if (!process.env.DIGITALOCEAN_ACCESS_TOKEN) {
    console.error("Set DIGITALOCEAN_ACCESS_TOKEN (see .env.example).");
    process.exit(2);
  }
  // Node's built-in WebSocket cannot send an Authorization header, so port-forward needs `ws`.
  return new HarnessRuntime({
    webSocketFactory: (url, headers) => new WebSocket(url, { headers }) as never,
  });
}

// A hash of the code and inputs that produced a run. Stages refuse to mix stamps.
export function stamp(): string {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!["node_modules", "runs", ".git"].includes(entry.name)) walk(path);
      } else if (/\.(ts|js|json|yaml)$/.test(entry.name) && entry.name !== "package-lock.json") {
        files.push(path);
      }
    }
  };
  walk(ROOT);
  const hash = createHash("sha256");
  for (const file of files.sort()) {
    hash.update(relative(ROOT, file));
    hash.update(readFileSync(file));
  }
  return hash.digest("hex").slice(0, 16);
}

// Known credential shapes. Event payloads and command output pass through this before they hit disk.
const SECRET_PATTERNS = [
  /\bdo[opr]_v1_[A-Za-z0-9]{20,}/g,
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
];
export function redact(text: string): string {
  return SECRET_PATTERNS.reduce((out, re) => out.replace(re, "[redacted]"), text);
}

export interface RunState {
  runId: string;
  stamp: string;
  sdkVersion: string;
  sessionId: string;
  sessionName: string;
  configId?: string;
  manifest: string;
}

export class Run {
  readonly dir: string;
  private readonly lockFile: string;

  private constructor(readonly id: string) {
    this.dir = join(ROOT, "runs", id);
    this.lockFile = join(this.dir, ".lock");
  }

  // A new run folder, for 01-create.ts.
  static create(): Run {
    const id = new Date().toISOString().replace(/[:.]/g, "-");
    const run = new Run(id);
    mkdirSync(run.dir, { recursive: true });
    writeFileSync(join(ROOT, "runs", "LATEST"), id + "\n");
    run.lock();
    return run;
  }

  // The run named by RUN=..., or the latest one. Refuses a run made by different code.
  static open(): { run: Run; state: RunState } {
    const id = process.env.RUN ?? readFileSync(join(ROOT, "runs", "LATEST"), "utf8").trim();
    const run = new Run(id);
    const state = run.read<RunState>("state");
    const now = stamp();
    if (state.stamp !== now && !process.env.ALLOW_STAMP_MISMATCH) {
      console.error(`run ${id} was made by code ${state.stamp}, this code is ${now}. Start a new run.`);
      process.exit(3);
    }
    run.lock();
    return { run, state };
  }

  private lock(): void {
    if (existsSync(this.lockFile)) {
      const pid = Number(readFileSync(this.lockFile, "utf8"));
      let alive = false;
      try {
        process.kill(pid, 0);
        alive = true;
      } catch {}
      if (alive) {
        console.error(`run ${this.id} is locked by pid ${pid}`);
        process.exit(4);
      }
    }
    writeFileSync(this.lockFile, String(process.pid));
    process.on("exit", () => rmSync(this.lockFile, { force: true }));
  }

  write(name: string, data: unknown): void {
    const body = { stage: name, stamp: stamp(), sdkVersion: SDK_VERSION, writtenAt: new Date().toISOString(), ...(data as object) };
    writeFileSync(join(this.dir, `${name}.json`), redact(JSON.stringify(body, null, 2)) + "\n");
  }

  read<T>(name: string): T {
    return JSON.parse(readFileSync(join(this.dir, `${name}.json`), "utf8")) as T;
  }

  has(name: string): boolean {
    return existsSync(join(this.dir, `${name}.json`));
  }

  append(file: string, line: unknown): void {
    appendFileSync(join(this.dir, file), redact(JSON.stringify(line)) + "\n");
  }

  // Wall-clock timings stay local (gitignored): the preview terms do not allow publishing benchmarks.
  timing(label: string, ms: number): void {
    appendFileSync(join(this.dir, "timings.local.jsonl"), JSON.stringify({ label, ms: Math.round(ms) }) + "\n");
  }
}

// Parses the "ℹ pass N" / "ℹ fail N" summary that node --test prints.
export function testCounts(output: string): { pass: number; fail: number } {
  const n = (word: string) => Number(new RegExp(`ℹ ${word} (\\d+)`).exec(output)?.[1] ?? NaN);
  return { pass: n("pass"), fail: n("fail") };
}

// A team-unique session name: the prefix plus a random suffix.
export function newSessionName(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10).padEnd(8, "0")}`;
}
