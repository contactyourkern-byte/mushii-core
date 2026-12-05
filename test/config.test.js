import test from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config.js";

test("loads safe defaults", () => {
  const config = loadConfig({});
  assert.equal(config.port, 3000);
  assert.equal(config.timezone, "Africa/Kigali");
  assert.equal(config.whatsappEnabled, false);
  assert.equal(config.whatsappAuthDir, "./data/auth");
  assert.equal(config.whatsappAuthEncryptionKey, "");
});

test("parses explicit configuration", () => {
  const authKey = Buffer.alloc(32, 0x24).toString("base64");
  const config = loadConfig({
    PORT: "8080",
    LOG_LEVEL: "debug",
    MUSHII_TIMEZONE: "Africa/Kigali",
    WHATSAPP_ENABLED: "true",
    MUSHII_AUTH_ENCRYPTION_KEY: authKey,
    MUSHII_OWNER_NUMBER: "250700000000"
  });
  assert.equal(config.port, 8080);
  assert.equal(config.logLevel, "debug");
  assert.equal(config.whatsappEnabled, true);
  assert.equal(config.whatsappAuthEncryptionKey, authKey);
  assert.equal(config.ownerNumber, "250700000000");
});

test("validates the WhatsApp auth encryption key as canonical base64 for exactly 32 bytes", () => {
  const key = Buffer.alloc(32, 0x42).toString("base64");
  const config = loadConfig({ MUSHII_AUTH_ENCRYPTION_KEY: key });

  assert.equal(config.whatsappAuthEncryptionKey, key);
  assert.equal(Object.isFrozen(config), true);
  assert.equal(Object.keys(config).includes("whatsappAuthEncryptionKey"), false);
  assert.equal(JSON.stringify(config).includes(key), false);
});

test("refuses to enable WhatsApp without a valid auth encryption key", () => {
  assert.throws(
    () => loadConfig({ WHATSAPP_ENABLED: "true" }),
    /MUSHII_AUTH_ENCRYPTION_KEY is required/
  );
});

test("allows the auth encryption key to be omitted while WhatsApp remains disabled", () => {
  const config = loadConfig({
    WHATSAPP_ENABLED: "false",
    MUSHII_AUTH_ENCRYPTION_KEY: ""
  });

  assert.equal(config.whatsappAuthEncryptionKey, "");
});

test("rejects malformed, non-canonical or wrong-sized auth encryption keys", () => {
  const wrongLength = Buffer.alloc(31, 0x42).toString("base64");
  const tooLong = Buffer.alloc(33, 0x42).toString("base64");
  const valid = Buffer.alloc(32, 0x42).toString("base64");
  const urlSafe = Buffer.alloc(32, 0xff).toString("base64").replace(/\//g, "_");

  for (const value of [
    "not-a-key",
    "short",
    wrongLength,
    tooLong,
    " " + valid,
    valid + " ",
    urlSafe
  ]) {
    assert.throws(
      () => loadConfig({ MUSHII_AUTH_ENCRYPTION_KEY: value }),
      /MUSHII_AUTH_ENCRYPTION_KEY/
    );
  }
});

test("rejects invalid ports and booleans", () => {
  assert.throws(() => loadConfig({ PORT: "70000" }), /PORT/);
  assert.throws(() => loadConfig({ WHATSAPP_ENABLED: "yes" }), /WHATSAPP_ENABLED/);
});

test("rejects unknown log levels and timezones", () => {
  assert.throws(() => loadConfig({ LOG_LEVEL: "verbose" }), /LOG_LEVEL/);
  assert.throws(() => loadConfig({ MUSHII_TIMEZONE: "Not/A_Zone" }), /timezone/);
});
