import test from "node:test";
import assert from "node:assert/strict";
import { EventBus } from "../src/core/event-bus.js";
import {
  WhatsAppAdapter,
  WHATSAPP_EVENTS
} from "../src/adapters/whatsapp/adapter.js";
import {
  getWhatsAppJidKind,
  isPrivateWhatsAppJid,
  WHATSAPP_STATUS_JID
} from "../src/adapters/whatsapp/jids.js";
import { initAuthCreds } from "../src/adapters/whatsapp/baileys-socket-factory.js";

function createHarness({
  authState = { creds: { registered: true }, keys: {} },
  logger = null,
  pairingCodeRequestDelayMs = 0
} = {}) {
  let processEvents;
  let loadCalls = 0;
  let factoryCalls = 0;
  let endCalls = 0;
  let logoutCalls = 0;
  const saves = [];
  const sent = [];
  const socketOptions = [];
  const pairingCalls = [];
  const initializations = [];

  const socket = {
    ev: {
      process(handler) {
        processEvents = handler;
      }
    },
    async sendMessage(jid, payload) {
      sent.push({ jid, payload });
      return { key: { id: "outbound-message-id" } };
    },
    async requestPairingCode(phoneNumber) {
      pairingCalls.push(phoneNumber);
      return "MUSHII-4821";
    },
    async end() {
      endCalls += 1;
    },
    async logout() {
      logoutCalls += 1;
    }
  };

  const authStore = {
    async load() {
      loadCalls += 1;
      return authState;
    },
    async initialize(credentials) {
      initializations.push(structuredClone(credentials));
      if (authState) throw new Error("Auth state already exists.");
      authState = { creds: structuredClone(credentials), keys: {} };
      return authState;
    },
    async saveCredentials(credentials, update) {
      saves.push({
        credentials: structuredClone(credentials),
        update: structuredClone(update)
      });
    }
  };

  const eventBus = new EventBus();
  const adapter = new WhatsAppAdapter({
    socketFactory: async (options) => {
      factoryCalls += 1;
      socketOptions.push(options);
      return socket;
    },
    authStore,
    eventBus,
    logger,
    pairingCodeRequestDelayMs
  });

  return {
    adapter,
    authStore,
    eventBus,
    socket,
    sent,
    saves,
    socketOptions,
    pairingCalls,
    initializations,
    waitUntilReady: async () => {
      for (let attempt = 0; attempt < 20 && typeof processEvents !== "function"; attempt += 1) {
        await new Promise((resolve) => setImmediate(resolve));
      }
      assert.equal(typeof processEvents, "function", "adapter did not attach its event processor");
    },
    counters: () => ({ loadCalls, factoryCalls, endCalls, logoutCalls }),
    process: async (events) => {
      assert.equal(typeof processEvents, "function", "adapter has not started");
      await processEvents(events);
    }
  };
}

function incomingMessage({
  jid = "250788123456@s.whatsapp.net",
  id = "incoming-1",
  fromMe = false,
  text = "hello",
  timestamp = 123
} = {}) {
  return {
    key: { remoteJid: jid, id, fromMe },
    messageTimestamp: timestamp,
    message: { conversation: text }
  };
}

test("JID classification accepts direct PN and LID only", () => {
  assert.equal(isPrivateWhatsAppJid("250788123456@s.whatsapp.net"), true);
  assert.equal(isPrivateWhatsAppJid("123456789012345@lid"), true);
  assert.equal(isPrivateWhatsAppJid("123456@g.us"), false);
  assert.equal(isPrivateWhatsAppJid("123456@newsletter"), false);
  assert.equal(getWhatsAppJidKind(WHATSAPP_STATUS_JID), "status");
  assert.equal(getWhatsAppJidKind("123456@broadcast"), "unsupported");
  assert.equal(getWhatsAppJidKind("123456@c.us"), "unsupported");
});

test("adapter construction has no auth or socket side effects", () => {
  const harness = createHarness();

  assert.deepEqual(harness.counters(), {
    loadCalls: 0,
    factoryCalls: 0,
    endCalls: 0,
    logoutCalls: 0
  });
});

test("start refuses missing auth state without creating credentials or opening a socket", async () => {
  const harness = createHarness({ authState: null });

  await assert.rejects(
    harness.adapter.start(),
    /registered WhatsApp auth state is unavailable/
  );

  assert.deepEqual(harness.counters(), {
    loadCalls: 1,
    factoryCalls: 0,
    endCalls: 0,
    logoutCalls: 0
  });
  assert.equal(harness.saves.length, 0);
});

test("start is idempotent and persists credential updates through the auth store", async () => {
  const harness = createHarness();
  const first = harness.adapter.start();
  const second = harness.adapter.start();

  await Promise.all([first, second]);

  assert.equal(harness.counters().loadCalls, 1);
  assert.equal(harness.counters().factoryCalls, 1);
  assert.equal(harness.socketOptions[0].auth.creds.registered, true);

  await harness.process({
    "creds.update": { registrationId: 42 }
  });

  assert.equal(harness.saves.length, 1);
  assert.deepEqual(harness.saves[0], {
    credentials: { registered: true },
    update: { registrationId: 42 }
  });
});

test("connection open and close are emitted as normalized state events", async () => {
  const harness = createHarness();
  const received = [];
  harness.eventBus.on(WHATSAPP_EVENTS.CONNECTION, (event) => received.push(event));

  await harness.adapter.start();
  await harness.process({ "connection.update": { connection: "open" } });
  await harness.process({
    "connection.update": {
      connection: "close",
      lastDisconnect: { error: { output: { statusCode: 515 } } }
    }
  });

  assert.deepEqual(received, [
    { state: "open" },
    { state: "closed", statusCode: 515 }
  ]);
});

test("private notify messages are normalized and emitted without Baileys message objects", async () => {
  const harness = createHarness();
  const received = [];
  harness.eventBus.on(WHATSAPP_EVENTS.PRIVATE_MESSAGE, (event) => received.push(event));

  await harness.adapter.start();
  await harness.process({
    "messages.upsert": {
      type: "notify",
      messages: [incomingMessage()]
    }
  });

  assert.deepEqual(received, [{
    kind: "private",
    messageId: "incoming-1",
    chatJid: "250788123456@s.whatsapp.net",
    senderJid: "250788123456@s.whatsapp.net",
    timestamp: 123,
    messageType: "conversation",
    text: "hello"
  }]);
  assert.equal("message" in received[0], false);
});

test("Status broadcasts are emitted separately from private messages", async () => {
  const harness = createHarness();
  const statuses = [];
  const privateMessages = [];
  harness.eventBus.on(WHATSAPP_EVENTS.STATUS, (event) => statuses.push(event));
  harness.eventBus.on(WHATSAPP_EVENTS.PRIVATE_MESSAGE, (event) => privateMessages.push(event));

  await harness.adapter.start();
  await harness.process({
    "messages.upsert": {
      type: "notify",
      messages: [incomingMessage({
        jid: WHATSAPP_STATUS_JID,
        id: "status-1",
        text: "status body"
      })]
    }
  });

  assert.equal(statuses.length, 1);
  assert.equal(statuses[0].kind, "status");
  assert.equal(statuses[0].text, "status body");
  assert.equal(privateMessages.length, 0);
});

test("groups, newsletters, broadcasts, self-sent and non-notify messages are ignored", async () => {
  const harness = createHarness();
  const received = [];
  harness.eventBus.on(WHATSAPP_EVENTS.PRIVATE_MESSAGE, (event) => received.push(event));

  await harness.adapter.start();
  await harness.process({
    "messages.upsert": {
      type: "notify",
      messages: [
        incomingMessage({ jid: "123456789@g.us" }),
        incomingMessage({ jid: "123456@newsletter" }),
        incomingMessage({ jid: "123456@broadcast" }),
        incomingMessage({ fromMe: true }),
        incomingMessage({ jid: "250788999999@lid", id: "lid-private" })
      ]
    }
  });
  await harness.process({
    "messages.upsert": {
      type: "append",
      messages: [incomingMessage({ id: "history-message" })]
    }
  });

  assert.equal(received.length, 1);
  assert.equal(received[0].messageId, "lid-private");
});

test("private text sends accept PN/LID JIDs and reject non-private destinations", async () => {
  const harness = createHarness();
  await harness.adapter.start();

  assert.equal(
    await harness.adapter.sendText("250788123456@s.whatsapp.net", "hello"),
    "outbound-message-id"
  );
  assert.equal(
    await harness.adapter.sendText("123456789012345@lid", "hello LID"),
    "outbound-message-id"
  );
  assert.equal(harness.sent.length, 2);

  for (const jid of [
    "123456@g.us",
    "123456@newsletter",
    "123456@broadcast",
    WHATSAPP_STATUS_JID,
    "123456@c.us"
  ]) {
    await assert.rejects(harness.adapter.sendText(jid, "blocked"), /direct phone-number or LID JID/);
  }

  assert.equal(harness.sent.length, 2);
});

test("stop closes the socket without logout or auth deletion and is idempotent", async () => {
  const harness = createHarness();
  await harness.adapter.start();

  await harness.adapter.stop();
  await harness.adapter.stop();

  assert.equal(harness.counters().endCalls, 1);
  assert.equal(harness.counters().logoutCalls, 0);
  assert.equal(harness.saves.length, 0);
});


test("pair initializes a fresh encrypted auth state explicitly and requests one code through the pinned Baileys socket API", async () => {
  const harness = createHarness({ authState: null });
  const pairing = harness.adapter.pair("250788123456", {
    createInitialCredentials: async () => ({
      registered: false,
      advSecretKey: "test-only-secret"
    })
  });

  await harness.waitUntilReady();
  assert.equal(await pairing, "MUSHII-4821");
  assert.deepEqual(harness.initializations, [{
    registered: false,
    advSecretKey: "test-only-secret"
  }]);
  assert.deepEqual(harness.pairingCalls, ["250788123456"]);
  assert.equal(harness.socketOptions.length, 1);
  assert.equal(harness.socketOptions[0].auth.creds.registered, false);

  // A second QR/update cannot generate another code for the same request.
  await harness.process({
    "connection.update": { qr: "another-placeholder" }
  });
  assert.equal(harness.pairingCalls.length, 1);

  await harness.process({ "connection.update": { connection: "open" } });
  assert.equal(await harness.adapter.waitForConnection(), true);
  assert.equal(harness.adapter.connectionState, "open");
});

test("pair waits for the configured socket startup delay before requesting a code", async () => {
  const delayMs = 40;
  const harness = createHarness({
    authState: null,
    pairingCodeRequestDelayMs: delayMs
  });
  const startedAt = Date.now();
  const pairing = harness.adapter.pair("250788123456", {
    createInitialCredentials: async () => ({ registered: false })
  });

  await harness.waitUntilReady();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(harness.pairingCalls, []);
  assert.equal(await pairing, "MUSHII-4821");
  assert.ok(Date.now() - startedAt >= delayMs);
  assert.deepEqual(harness.pairingCalls, ["250788123456"]);
});

test("pair aborts if the socket closes during startup delay and logs safe disconnect details", async () => {
  const warnings = [];
  const harness = createHarness({
    authState: null,
    logger: { warn: (message) => warnings.push(message) },
    pairingCodeRequestDelayMs: 40
  });
  const pairing = harness.adapter.pair("250788123456", {
    createInitialCredentials: async () => ({ registered: false })
  });
  const rejectedPairing = assert.rejects(
    pairing,
    /closed before the pairing-code request could be sent/
  );

  await harness.waitUntilReady();
  await harness.process({
    "connection.update": {
      connection: "close",
      lastDisconnect: {
        error: {
          name: "Boom",
          code: "ECONNRESET",
          message: "Lost connection for 250788123456; token=super-secret-token-value",
          output: { statusCode: 515 }
        }
      }
    }
  });
  await rejectedPairing;

  assert.deepEqual(harness.pairingCalls, []);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /status=515/);
  assert.match(warnings[0], /ECONNRESET/);
  assert.doesNotMatch(warnings[0], /250788123456|super-secret-token-value/);
  assert.equal(harness.counters().logoutCalls, 0);
});

test("pair reuses a previously initialized but still-unregistered auth state", async () => {
  const pendingAuthState = {
    creds: { registered: false, registrationId: 7 },
    keys: {}
  };
  const harness = createHarness({ authState: pendingAuthState });
  const pairing = harness.adapter.pair("250788123456", {
    createInitialCredentials: async () => {
      throw new Error("existing pending credentials must be reused");
    }
  });

  await harness.waitUntilReady();
  assert.equal(await pairing, "MUSHII-4821");
  assert.equal(harness.initializations.length, 0);
  assert.deepEqual(harness.pairingCalls, ["250788123456"]);
  assert.equal(harness.socketOptions[0].auth.creds.registrationId, 7);
});

test("pair refuses to create a second link for an already registered WhatsApp account", async () => {
  const harness = createHarness();

  await assert.rejects(
    harness.adapter.pair("250788123456", {
      createInitialCredentials: async () => ({ registered: false })
    }),
    /already paired/
  );

  assert.equal(harness.counters().loadCalls, 1);
  assert.equal(harness.counters().factoryCalls, 0);
  assert.equal(harness.initializations.length, 0);
});

test("pairing validates the owner phone number and explicit credential factory before touching storage", async () => {
  const harness = createHarness();

  await assert.rejects(
    harness.adapter.pair("+250788123456", {
      createInitialCredentials: async () => ({ registered: false })
    }),
    /8 to 15 digits/
  );
  await assert.rejects(
    harness.adapter.pair("250 788 123456", {
      createInitialCredentials: async () => ({ registered: false })
    }),
    /8 to 15 digits/
  );
  await assert.rejects(
    harness.adapter.pair("250788123456"),
    /createInitialCredentials/
  );

  assert.equal(harness.counters().loadCalls, 0);
  assert.equal(harness.counters().factoryCalls, 0);
});

test("pairing failure logs safe diagnostics without exposing phone numbers or secrets", async () => {
  const warnings = [];
  const harness = createHarness({
    authState: null,
    logger: { warn: (message) => warnings.push(message) }
  });
  harness.socket.requestPairingCode = async () => {
    const error = new Error("Request failed for 250788123456; auth token=super-secret-token-value");
    error.code = "ECONNRESET";
    error.output = { statusCode: 503 };
    throw error;
  };

  const pairing = harness.adapter.pair("250788123456", {
    createInitialCredentials: async () => ({ registered: false })
  });

  const rejectedPairing = assert.rejects(pairing, /could not issue a pairing code/);
  await harness.waitUntilReady();
  await rejectedPairing;
  assert.equal(harness.counters().endCalls, 1);
  assert.equal(harness.counters().logoutCalls, 0);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /ECONNRESET/);
  assert.match(warnings[0], /503/);
  assert.doesNotMatch(warnings[0], /250788123456|super-secret-token-value/);
});

test("waitForConnection rejects when the transport closes before opening", async () => {
  const harness = createHarness();
  await harness.adapter.start();

  const waiting = harness.adapter.waitForConnection({ timeoutMs: 2_000 });
  await harness.process({
    "connection.update": {
      connection: "close",
      lastDisconnect: { error: { output: { statusCode: 515 } } }
    }
  });

  await assert.rejects(waiting, /closed before a connection was established/);
  assert.equal(harness.adapter.connectionState, "closed");
});


test("pinned Baileys initAuthCreds creates an unregistered credential set for explicit pairing", () => {
  const credentials = initAuthCreds();

  assert.equal(credentials.registered, false);
  assert.equal(typeof credentials.registrationId, "number");
  assert.equal(typeof credentials.advSecretKey, "string");
  assert.ok(credentials.noiseKey.public instanceof Uint8Array);
  assert.ok(credentials.noiseKey.private instanceof Uint8Array);
  assert.ok(credentials.pairingEphemeralKeyPair.public instanceof Uint8Array);
  assert.ok(credentials.signedIdentityKey.public instanceof Uint8Array);
  assert.ok(credentials.signedPreKey.keyPair.private instanceof Uint8Array);
});
