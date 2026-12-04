import test from "node:test";
import assert from "node:assert/strict";
import { createLogger } from "../src/core/logger.js";

test("redacts secrets from structured metadata", () => {
  const original = console.log;
  let output = "";
  console.log = (line) => { output = line; };
  try {
    createLogger({ level: "info" }).info("safe event", {
      apiKey: "do-not-log",
      nested: { sessionId: "also-secret", mode: "private" }
    });
  } finally {
    console.log = original;
  }
  const record = JSON.parse(output);
  assert.equal(record.metadata.apiKey, "[REDACTED]");
  assert.equal(record.metadata.nested.sessionId, "[REDACTED]");
  assert.equal(record.metadata.nested.mode, "private");
});

test("does not write raw error messages to logs", () => {
  const original = console.error;
  let output = "";
  console.error = (line) => { output = line; };
  try {
    createLogger({ level: "error" }).error("operation failed", {
      error: new Error("session=private-token")
    });
  } finally {
    console.error = original;
  }
  assert.equal(output.includes("private-token"), false);
  assert.match(output, /ERROR_DETAILS_SUPPRESSED/);
});
