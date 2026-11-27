// What breaks: an egress allowlist that forgets a host. A bare sandbox (no agent) that may reach
// github.com only tries npm, PyPI and a plain HTTPS fetch, and we record the errors it gets.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { client, NAME_PREFIX, newSessionName, redact, ROOT, SDK_VERSION, stamp } from "../lib/run.js";

const hr = client();
const manifest = {
  name: newSessionName(`${NAME_PREFIX}-egress`),
  harness: "none",
  size: "mars-1vcpu-1gb",
  idle_timeout: "5m",
  egress: ["github.com"],
};

const results: Record<string, unknown>[] = [];
{
  await using sandbox = await hr.sessions.create({ manifest });
  const tries: [string, string][] = [
    ["allowed: git ls-remote github.com", "git ls-remote https://github.com/The-DevOps-Daily/do-sandbox-coding-agent HEAD | cut -c1-12"],
    ["blocked: npm view", "npm view left-pad version --fetch-retries=0 --fetch-timeout=15000"],
    ["blocked: pip download", "pip download --no-deps --timeout 15 --retries 0 -d /tmp/p requests"],
    ["blocked: curl example.com", "curl -sS -m 15 -o /dev/null -w '%{http_code}' https://example.com"],
    ["platform host: registry.digitalocean.com", "curl -sS -m 15 -o /dev/null -w '%{http_code}' https://registry.digitalocean.com/v2/"],
  ];
  for (const [label, command] of tries) {
    const out = await sandbox.exec(command, { timeoutMs: 60_000 });
    results.push({ label, command, exitCode: out.exitCode, stdout: out.stdout.trim().slice(-800), stderr: out.stderr.trim().slice(-800) });
    console.log(`${label}: exit ${out.exitCode}\n  ${(out.stdout + out.stderr).trim().split("\n").slice(-3).join("\n  ")}`);
  }
} // destroyed here, and the config the API saved for it is deleted

const file = join(ROOT, "runs", `break-egress-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
writeFileSync(file, redact(JSON.stringify({ stamp: stamp(), sdkVersion: SDK_VERSION, manifest, results }, null, 2)) + "\n");
console.log(`wrote ${file}`);
