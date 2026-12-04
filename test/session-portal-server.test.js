import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { createSessionPortalServer } from "../src/session-portal/server.js";

const ownerToken = "a".repeat(64);
const portalOrigin = "https://contactyourkern-byte.github.io";
let server;
let baseUrl;

before(async () => {
  server = createSessionPortalServer({ ownerToken, portalOrigin });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  baseUrl = \`http://127.0.0.1:\${address.port}\`;
});

after(async () => {
  if (server?.listening) {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
});

test("health is public, no-store and confirms pairing is disabled", async () => {
  const response = await fetch(\`\${baseUrl}/api/v1/health\`, {
    headers: { Origin: portalOrigin }
  });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store, max-age=0");
  assert.equal(response.headers.get("access-control-allow-origin"), portalOrigin);
  assert.equal(body.ok, true);
  assert.equal(body.pairing.enabled, false);
  assert.equal(body.pairing.status, "not_ready");
});

test("rejects a foreign website origin", async () => {
  const response = await fetch(\`\${baseUrl}/api/v1/health\`, {
    headers: { Origin: "https://untrusted.example" }
  });
  const body = await response.json();

  assert.equal(response.status, 403);
  assert.equal(body.error.code, "ORIGIN_NOT_ALLOWED");
});

test("requires owner authentication before accepting pairing requests", async () => {
  const response = await fetch(\`\${baseUrl}/api/v1/pairing-attempts\`, {
    method: "POST",
    headers: {
      Origin: portalOrigin,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ phoneNumber: "250788123456" })
  });
  const body = await response.json();

  assert.equal(response.status, 401);
  assert.equal(body.error.code, "OWNER_AUTH_REQUIRED");
});

test("validates phone format but never creates a fake pairing session", async () => {
  const invalid = await fetch(\`\${baseUrl}/api/v1/pairing-attempts\`, {
    method: "POST",
    headers: {
      Origin: portalOrigin,
      Authorization: \`Bearer \${ownerToken}\`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ phoneNumber: "not-a-number" })
  });
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).error.code, "INVALID_PHONE_NUMBER");

  const valid = await fetch(\`\${baseUrl}/api/v1/pairing-attempts\`, {
    method: "POST",
    headers: {
      Origin: portalOrigin,
      Authorization: \`Bearer \${ownerToken}\`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ phoneNumber: "250788123456" })
  });
  const body = await valid.json();

  assert.equal(valid.status, 503);
  assert.equal(body.error.code, "PAIRING_NOT_READY");
  assert.match(body.error.message, /No WhatsApp session was created/);
  assert.equal(JSON.stringify(body).includes("250788123456"), false);
});

test("rejects a pairing request that is not JSON", async () => {
  const response = await fetch(\`\${baseUrl}/api/v1/pairing-attempts\`, {
    method: "POST",
    headers: {
      Origin: portalOrigin,
      Authorization: \`Bearer \${ownerToken}\`,
      "Content-Type": "text/plain"
    },
    body: "phoneNumber=250788123456"
  });
  const body = await response.json();

  assert.equal(response.status, 415);
  assert.equal(body.error.code, "JSON_REQUIRED");
});

test("requires a strong owner token and a valid portal origin", () => {
  assert.throws(
    () => createSessionPortalServer({ ownerToken: "short", portalOrigin }),
    /at least 32 characters/
  );
  assert.throws(
    () => createSessionPortalServer({ ownerToken, portalOrigin: "http://public.example" }),
    /must use HTTPS/
  );
});
