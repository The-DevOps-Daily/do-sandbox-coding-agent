// Stage 5: start the fixed app inside the sandbox and reach it from this machine through a port-forward.
// Harness Runtime has no public preview URL; the tunnel is the only way in.
import { createServer, type Socket } from "node:net";
import { client, registerSandboxSecrets, Run } from "./lib/run.js";

const SANDBOX_PORT = 8080;
const LOCAL_PORT = Number(process.env.LOCAL_PORT ?? 18080);

const hr = client();
const { run, state } = Run.open();
const session = await hr.sessions.get(state.sessionId);
await registerSandboxSecrets(session);

// spawn returns while the server runs. Its stdout tells us when it is listening.
let listening!: () => void;
const ready = new Promise<void>((resolve) => (listening = resolve));
// The server runs the agent's code, so it runs as the agent's user, not as root.
const server = await session.spawn(["runuser", "-u", "agent", "--", "env", `PORT=${SANDBOX_PORT}`, "node", "src/server.js"], {
  cwd: "/workspace/repo/fixture",
  onStdout: (text) => {
    process.stdout.write(`[sandbox] ${text}`);
    if (text.includes("listening")) listening();
  },
  onStderr: (text) => process.stderr.write(`[sandbox] ${text}`),
});
await Promise.race([ready, new Promise((_, reject) => setTimeout(() => reject(new Error("server did not start")), 30_000))]);

// One tunnel per local TCP connection: bytes from the socket go into the tunnel, and back.
let tunnels = 0;
const local = createServer(async (socket: Socket) => {
  tunnels++;
  try {
    const tunnel = await session.portForward(SANDBOX_PORT, (bytes) => socket.write(bytes));
    socket.on("data", (chunk) => tunnel.send(new Uint8Array(chunk)));
    socket.on("close", () => tunnel.close());
    tunnel.closed.then(() => socket.end());
  } catch (err) {
    console.error(`tunnel refused: ${(err as Error).message}`);
    socket.destroy();
  }
});
await new Promise<void>((resolve) => local.listen(LOCAL_PORT, "127.0.0.1", resolve));
console.log(`forwarding 127.0.0.1:${LOCAL_PORT} -> sandbox :${SANDBOX_PORT}`);

const requests: { path: string; status: number; body: string }[] = [];
for (const path of ["/healthz", "/size?bytes=1024", "/size?bytes=1048575", "/size?bytes=-5"]) {
  const t0 = performance.now();
  const res = await fetch(`http://127.0.0.1:${LOCAL_PORT}${path}`, { headers: { connection: "close" } });
  const body = (await res.text()).trim();
  run.timing(`preview-request ${path}`, performance.now() - t0);
  requests.push({ path, status: res.status, body });
  console.log(`GET ${path} -> ${res.status} ${body}`);
}

server.kill();
await new Promise((resolve) => local.close(resolve));
run.write("05-preview", { sandboxPort: SANDBOX_PORT, localPort: LOCAL_PORT, tunnels, requests });
process.exit(0);
