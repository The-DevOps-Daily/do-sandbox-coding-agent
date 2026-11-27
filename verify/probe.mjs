// Runs in a fresh sandbox, in its own process. Loads the agent's formatBytes, calls it on the
// inputs read from stdin and prints the results as JSON on the last line. It asserts nothing:
// the comparison happens on the machine that runs 04-verify.ts.
const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const inputs = JSON.parse(Buffer.concat(chunks).toString());
const { formatBytes } = await import(process.argv[2]);
const results = inputs.map((input) => {
  try {
    return { ok: String(formatBytes(Number(input))) };
  } catch (err) {
    return { err: err?.name ?? String(err) };
  }
});
process.stdout.write("\n" + JSON.stringify(results) + "\n");
