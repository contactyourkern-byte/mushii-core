import test from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config.js";
import { MushiiApplication } from "../src/core/application.js";

test("application starts and stops cleanly", async () => {
  const original = console.log;
  console.log = () => {};
  const app = new MushiiApplication(loadConfig({}));
  try {
    assert.equal(app.started, false);
    await app.start();
    assert.equal(app.started, true);
    await app.start();
    assert.equal(app.started, true);
    await app.stop();
    assert.equal(app.started, false);
  } finally {
    await app.stop();
    console.log = original;
  }
});
