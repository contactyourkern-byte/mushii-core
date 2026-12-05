import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { EventBus } from "../src/core/event-bus.js";
import { WhatsAppPairingManager } from "../src/session-portal/pairing-manager.js";
import { createSessionPortalServer } from "../src/session-portal/server.js";

const OWNER_TOKEN = "m".repeat(64);
const PORTAL_ORIGIN = "https://contactyourkern-byte.github.io";
const ATTEMPT_ID = "84c9a2de-463a-4b9d-b680-8b41a6e8c7ab";

function createManagerHarness({ authState = null, pairBehavior = null } = {}) {
  const created = [];
  const authStore = {
    async load() {
      return authState;
    }
  };

  const manager = new WhatsAppPairingManager({
    authStore,
    createInitialCredentials: () => ({ registered: false }),
    createTransport: () => {
      const eventBus = new EventBus();
      let resolveConnection;
      let rejectConnection;
      const connectionPromise = new Promise((resolve, reject) => {
        resolveConnection = resolve;
        rejectConnection = reject;
      });
      const adapter = {
        connectionState: "idle",
        started: false,
        stopped: false,
        phoneNumber: null,
        async start() {
          this.started = true;
          this.connectionState = "connecting";
        },
        async pair(phoneNumber) {
          this.phoneNumber = phoneNumber;
          this.connectionState = "connecting";
          return pairBehavior ? pairBehavior(phoneNumber, this) : "ABCD-1234";
        },
        waitForConnection() {
          return connectionPromise;
        },
        async stop() {
          this.stopped = true;
          this.connectionState = "closed";
        },
        open() {
          this.connectionState = "open";
          void eventBus.emit("whatsapp.connection", { state: "open" });
          resolveConnection(true);
        },
        close() {
          this.connectionState = "closed";
          void eventBus.emit("whatsapp.connection", { state: "closed" });
          rejectConnection(new Error("closed"));
        }
      };
      const transport = { adapter, eventBus };
      created.push(transport);
      return transport;
    }
  });

  return { manager, created };
}

const servers = new Set();
afterEach(async () => {
  for (const server of servers) {
    if (server.listening) {
      await new Promise((resolve) => server.close(resolve));
    }
  }
  servers.clear();
});

async function startServer(pairingManager) {
  const server = createSessionPortalServer({
    ownerToken: OWNER_TOKEN,
    portalOrigin: PORTAL_ORIGIN,
    pairingManager
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  servers.add(server);
  return "http://127.0.0.1:" + server.address().port;
}

test("cloud pairing manager creates one challenge and hides it after connection", async () => {
  const harness = createManagerHarness();
  await harness.manager.start();

  const attempt = await harness.manager.createAttempt("250788123456");
  assert.equal(attempt.status, "awaiting_link");
  assert.equal(attempt.pairingCode, "ABCD-1234");
  assert.equal(harness.manager.getActiveAttempt().id, attempt.id);
  assert.equal("phoneNumber" in attempt, false);
  assert.equal(harness.created[0].adapter.phoneNumber, "250788123456");

  harness.created[0].adapter.open();
  await new Promise((resolve) => setImmediate(resolve));

  const connected = harness.manager.getAttempt(attempt.id);
  assert.equal(connected.status, "connected");
  assert.equal("pairingCode" in connected, false);
  assert.deepEqual(harness.manager.getSessionStatus(), {
    state: "connected",
    paired: true
  });
  assert.equal(harness.created[0].adapter.stopped, false);
});

test("cloud pairing manager rejects invalid numbers and overlapping attempts", async () => {
  const harness = createManagerHarness();
  await harness.manager.start();

  await assert.rejects(
    harness.manager.createAttempt("not-a-number"),
    (error) => error.code === "INVALID_PHONE_NUMBER" && error.status === 400
  );

  const attempt = await harness.manager.createAttempt("250788123456");
  await assert.rejects(
    harness.manager.createAttempt("250700000000"),
    (error) => error.code === "PAIRING_IN_PROGRESS" && error.status === 409
  );
  assert.equal(harness.created.length, 1);

  await harness.manager.cancelAttempt(attempt.id);
});

test("cloud pairing manager rejects concurrent creation before the first request finishes", async () => {
  const harness = createManagerHarness();
  await harness.manager.start();

  let resolveCode;
  const pendingPairing = createManagerHarness({
    pairBehavior: () => new Promise((resolve) => { resolveCode = resolve; })
  });
  await pendingPairing.manager.start();

  const first = pendingPairing.manager.createAttempt("250788123456");
  await new Promise((resolve) => setImmediate(resolve));
  await assert.rejects(
    pendingPairing.manager.createAttempt("250700000000"),
    (error) => error.code === "PAIRING_IN_PROGRESS" && error.status === 409
  );
  resolveCode("ABCD-1234");
  const attempt = await first;
  assert.equal(attempt.status, "awaiting_link");
  assert.equal(pendingPairing.created.length, 1);
  await pendingPairing.manager.cancelAttempt(attempt.id);
});

test("cancellation during code generation never resurrects the pairing transport", async () => {
  let resolveCode;
  const harness = createManagerHarness({
    pairBehavior: () => new Promise((resolve) => { resolveCode = resolve; })
  });
  await harness.manager.start();

  const creation = harness.manager.createAttempt("250788123456");
  await new Promise((resolve) => setImmediate(resolve));
  const active = harness.manager.getActiveAttempt();
  assert.equal(active.status, "requesting_code");

  const cancelled = await harness.manager.cancelAttempt(active.id);
  assert.equal(cancelled.status, "cancelled");
  resolveCode("ABCD-1234");

  const result = await creation;
  assert.equal(result.status, "cancelled");
  assert.equal("pairingCode" in result, false);
  assert.equal(harness.created[0].adapter.stopped, true);
  assert.equal(harness.manager.getActiveAttempt(), null);
});


test("cancelling a cloud pairing closes the socket without deleting auth state", async () => {
  const harness = createManagerHarness();
  await harness.manager.start();
  const attempt = await harness.manager.createAttempt("250788123456");

  const cancelled = await harness.manager.cancelAttempt(attempt.id);
  assert.equal(cancelled.status, "cancelled");
  assert.equal("pairingCode" in cancelled, false);
  assert.equal(harness.created[0].adapter.stopped, true);
  assert.equal(harness.manager.getActiveAttempt(), null);
  assert.deepEqual(harness.manager.getSessionStatus(), {
    state: "unpaired",
    paired: false
  });
  assert.equal(harness.manager.getAttempt("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"), null);
});

test("cloud pairing manager reconnects a registered encrypted session on backend startup", async () => {
  const harness = createManagerHarness({
    authState: { creds: { registered: true }, keys: {} }
  });
  await harness.manager.start();

  assert.equal(harness.created.length, 1);
  assert.equal(harness.created[0].adapter.started, true);
  assert.equal(harness.manager.getSessionStatus().state, "connecting");

  harness.created[0].adapter.open();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(harness.manager.getSessionStatus().state, "connected");
});

test("cloud Session Portal requires owner auth and exposes only temporary pairing material", async () => {
  const harness = createManagerHarness();
  await harness.manager.start();
  const baseUrl = await startServer(harness.manager);

  const unauthorized = await fetch(baseUrl + "/api/v1/session", {
    headers: { Origin: PORTAL_ORIGIN }
  });
  assert.equal(unauthorized.status, 401);

  const headers = {
    Origin: PORTAL_ORIGIN,
    Authorization: "Bearer " + OWNER_TOKEN,
    Accept: "application/json"
  };
  const session = await fetch(baseUrl + "/api/v1/session", { headers });
  assert.equal(session.status, 200);
  const sessionBody = await session.json();
  assert.equal(sessionBody.session.state, "unpaired");
  assert.equal(sessionBody.activeAttempt, null);

  const created = await fetch(baseUrl + "/api/v1/pairing-attempts", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ phoneNumber: "250788123456" })
  });
  assert.equal(created.status, 201);
  const body = await created.json();
  assert.equal(body.attempt.pairingCode, "ABCD-1234");
  assert.equal(body.attempt.status, "awaiting_link");
  assert.equal(JSON.stringify(body).includes("250788123456"), false);

  const fetched = await fetch(baseUrl + "/api/v1/pairing-attempts/" + body.attempt.id, { headers });
  assert.equal(fetched.status, 200);
  assert.equal((await fetched.json()).attempt.pairingCode, "ABCD-1234");

  const cancelled = await fetch(baseUrl + "/api/v1/pairing-attempts/" + body.attempt.id, {
    method: "DELETE",
    headers
  });
  assert.equal(cancelled.status, 200);
  assert.equal((await cancelled.json()).attempt.status, "cancelled");
});

test("cloud Session Portal health advertises readiness only when a manager is supplied", async () => {
  const baseUrl = await startServer(null);
  const response = await fetch(baseUrl + "/api/v1/health", {
    headers: { Origin: PORTAL_ORIGIN }
  });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.pairing.enabled, false);
  assert.equal(body.pairing.status, "not_ready");
});
