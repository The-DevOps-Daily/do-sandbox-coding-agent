// Stage 6: destroy the session, delete the config the API saved for it, and prove both are gone.
// Also checks the managed model key: readable inside the sandbox, and revoked once the config is deleted.
import { NotFoundError } from "@digitalocean/dots/harness-runtime";
import { addSecret, client, Run } from "./lib/run.js";

const INFERENCE = "https://inference.do-ai.run/v1/models";
const KEY_VARS = ["HARNESS_INFERENCE_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_API_KEY"];

const hr = client();
const { run, state } = Run.open();
const session = await hr.sessions.get(state.sessionId).catch((err) => {
  if (err instanceof NotFoundError) return undefined;
  throw err;
});

const keyStatus = async (key: string) => (await fetch(INFERENCE, { headers: { authorization: `Bearer ${key}` } })).status;
const exists = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
    return true;
  } catch (err) {
    if (err instanceof NotFoundError) return false;
    throw err;
  }
};

// Any process in the sandbox can read the model key. Hold it in memory only, to test it after cleanup.
let key: string | undefined;
let keyVar: string | undefined;
const keyChecks: { when: string; status: number }[] = [];
if (session && process.env.SKIP_KEY_CHECK !== "1") {
  for (const name of KEY_VARS) {
    const out = await session.exec(["printenv", name]);
    if (out.exitCode === 0 && out.stdout.trim()) {
      key = out.stdout.trim();
      keyVar = name;
      addSecret(key);
      break;
    }
  }
  if (key) keyChecks.push({ when: "before destroy, from outside the sandbox", status: await keyStatus(key) });
}

// destroy() on a session found with sessions.get() deletes the session only. The SDK deletes the saved
// config just for a Session object that came from sessions.create() in the same process.
if (session) await session.destroy();
const after = await hr.sessions.get(state.sessionId).catch((err) => {
  if (err instanceof NotFoundError) return undefined;
  throw err;
});
const sessionAfter = after ? after.status : "not found";
const configAfterDestroy = state.configId ? await exists(() => hr.environments.get(state.configId!)) : false;
if (key) keyChecks.push({ when: "after session destroy", status: await keyStatus(key) });

if (state.configId && configAfterDestroy) await hr.environments.delete(state.configId);
const configGone = state.configId ? !(await exists(() => hr.environments.get(state.configId!))) : true;

// Revocation may lag; poll the key for up to two minutes.
if (key) {
  for (let i = 0; i < 12; i++) {
    const status = await keyStatus(key);
    keyChecks.push({ when: `after config delete, try ${i + 1}`, status });
    if (status === 401 || status === 403) break;
    await new Promise((r) => setTimeout(r, 10_000));
  }
}
key = undefined;

const leftovers: string[] = [];
for await (const s of hr.sessions.list({ search: state.sessionName })) {
  if (s.status !== "SESSION_STATUS_DESTROYED") leftovers.push(`${s.info.name} ${s.status}`);
}

run.write("06-cleanup", {
  sessionId: state.sessionId,
  sessionAfterDestroy: sessionAfter,
  configId: state.configId,
  configStillThereAfterSessionDestroy: configAfterDestroy,
  configGone,
  keyVar,
  keyChecks,
  leftovers,
});
console.log(`session after destroy: ${sessionAfter}`);
console.log(`config ${state.configId}: still there after destroy = ${configAfterDestroy}, gone now = ${configGone}`);
for (const c of keyChecks) console.log(`model key (${keyVar}) ${c.when}: HTTP ${c.status}`);
console.log(`leftover sessions: ${leftovers.length ? leftovers.join(", ") : "none"}`);
