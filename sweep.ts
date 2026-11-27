// Destroys every session this repo created (by name prefix) and deletes their saved configs.
// Run it after a crash, and on a schedule if you automate the pipeline.
import { client, NAME_PREFIX } from "./lib/run.js";

const hr = client();
const dryRun = process.argv.includes("--dry-run");

let sessions = 0;
for await (const s of hr.sessions.list({ search: NAME_PREFIX })) {
  if (!s.info.name?.startsWith(NAME_PREFIX) || s.status === "SESSION_STATUS_DESTROYED") continue;
  sessions++;
  console.log(`${dryRun ? "would destroy" : "destroying"} session ${s.info.name} (${s.status}, ${s.pauseReason ?? "running"})`);
  if (!dryRun) await s.destroy();
}

let configs = 0;
for await (const env of hr.environments.list({ search: NAME_PREFIX })) {
  if (!env.name.startsWith(NAME_PREFIX)) continue;
  configs++;
  console.log(`${dryRun ? "would delete" : "deleting"} config ${env.name} (${env.id})`);
  if (!dryRun) await hr.environments.delete(env.id);
}
console.log(`${sessions} session(s), ${configs} config(s) ${dryRun ? "found" : "removed"}`);
