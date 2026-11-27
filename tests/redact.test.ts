import { test } from "node:test";
import assert from "node:assert/strict";
import { addSecret, redact } from "../lib/run.js";

test("redacts a registered value whatever its shape", () => {
  const value = "plain-looking-value-0123456789";
  addSecret(value);
  assert.equal(redact(`key=${value}; again ${value}`), "key=[redacted]; again [redacted]");
});

test("redacts credential shapes", () => {
  for (const s of ["dop_v1_" + "a".repeat(64), "doo_v1_" + "b".repeat(64), "sk-ant-api03-" + "c".repeat(40), "ghp_" + "d".repeat(36), "Bearer " + "e".repeat(40)]) {
    assert.equal(redact(`x ${s} y`).includes(s), false, s.slice(0, 8));
  }
});
