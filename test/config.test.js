import test from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config.js";

test("loads safe defaults", () => {
  const config = loadConfig({});
  assert.equal(config.port, 3000);
  assert.equal(config.timezone, "Africa/Kigali");
  assert.equal(config.whatsappEnabled, false);
  assert.equal(config.whatsappAuthDir, "./data/auth");
});

test("parses explicit configuration", () => {
  const config = loadConfig({
    PORT: "8080",
    LOG_LEVEL: "debug",
    MUSHII_TIMEZONE: "Africa/Kigali",
    WHATSAPP_ENABLED: "true",
    MUSHII_OWNER_NUMBER: "250700000000"
  });
  assert.equal(config.port, 8080);
  assert.equal(config.logLevel, "debug");
  assert.equal(config.whatsappEnabled, true);
  assert.equal(config.ownerNumber, "250700000000");
});

test("rejects invalid ports and booleans", () => {
  assert.throws(() => loadConfig({ PORT: "70000" }), /PORT/);
  assert.throws(() => loadConfig({ WHATSAPP_ENABLED: "yes" }), /WHATSAPP_ENABLED/);
});

test("rejects unknown log levels and timezones", () => {
  assert.throws(() => loadConfig({ LOG_LEVEL: "verbose" }), /LOG_LEVEL/);
  assert.throws(() => loadConfig({ MUSHII_TIMEZONE: "Not/A_Zone" }), /timezone/);
});
