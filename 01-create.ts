// Stage 1: create a Claude Code session from agent.yaml and wait until it is ready.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { client, NAME_PREFIX, newSessionName, ROOT, Run, SDK_VERSION, stamp } from "./lib/run.js";

const hr = client();

// Refuse to start while an earlier run's session is still alive: run `npm run sweep` first.
for await (const s of hr.sessions.list({ search: NAME_PREFIX })) {
  if (s.info.name?.startsWith(NAME_PREFIX) && s.status !== "SESSION_STATUS_DESTROYED") {
    console.error(`session ${s.info.name} (${s.status}) is still alive. Run npm run sweep first.`);
    process.exit(1);
  }
}

const run = Run.create();
const name = newSessionName(NAME_PREFIX);
// The API ignores the `name` option of a create from a manifest and makes up a name, so the
// name goes into the manifest itself. sweep.ts finds leftovers by this prefix.
const manifest = `name: ${name}\n` + readFileSync(join(ROOT, "agent.yaml"), "utf8");

const t0 = performance.now();
// wait: true (the default) polls every 2 s until READY. A session that fails is destroyed before this throws.
const session = await hr.sessions.create({ manifest });
run.timing("create-until-ready", performance.now() - t0);

const info = session.info;
run.write("state", {
  runId: run.id,
  stamp: stamp(),
  sdkVersion: SDK_VERSION,
  sessionId: session.id,
  sessionName: info.name,
  configId: info.configId ?? undefined,
  manifest,
});
run.write("01-create", {
  sessionId: session.id,
  name: info.name,
  status: session.status,
  agentKind: info.agentKind,
  region: info.region,
  idleTimeoutSeconds: info.idleTimeoutSeconds,
  keepWarm: info.keepWarm,
  configId: info.configId,
  // Everything else the API returned, minus the manifest (already in state.json).
  raw: { ...info, manifest: undefined },
});
console.log(`run ${run.id}: session ${info.name} (${session.id}) is ${session.status}`);
