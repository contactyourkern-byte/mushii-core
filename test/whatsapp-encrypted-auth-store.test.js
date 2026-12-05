import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  EncryptedWhatsAppAuthStore,
  SIGNAL_KEY_TYPES
} from "../src/adapters/whatsapp/encrypted-auth-store.js";

const KEY = Buffer.alloc(32, 0x5a);

async function createFixture() {
  const root = await mkdtemp(join(tmpdir(), "mushii-auth-store-"));
  const directory = join(root, "private", "auth");
  const store = new EncryptedWhatsAppAuthStore({
    directory,
    encryptionKey: KEY
  });

  return {
    root,
    directory,
    store,
    async cleanup() {
      await rm(root, { recursive: true, force: true });
    }
  };
}

test("requires a valid 32-byte encryption key", () => {
  assert.throws(
    () => new EncryptedWhatsAppAuthStore({ directory: "/tmp/auth" }),
    /encryptionKey/
  );
  assert.throws(
    () => new EncryptedWhatsAppAuthStore({
      directory: "/tmp/auth",
      encryptionKey: Buffer.alloc(31)
    }),
    /exactly 32 bytes/
  );
  assert.throws(
    () => new EncryptedWhatsAppAuthStore({
      directory: "/tmp/auth",
      encryptionKey: "not-a-key"
    }),
    /canonical base64/
  );
  assert.throws(
    () => new EncryptedWhatsAppAuthStore({
      directory: "/tmp/auth",
      encryptionKey: " " + KEY.toString("base64")
    }),
    /canonical base64/
  );
});

test("a missing vault returns null and never generates credentials", async () => {
  const fixture = await createFixture();

  try {
    assert.equal(await fixture.store.load(), null);
    assert.deepEqual(await readdir(fixture.directory), []);
    const directoryInfo = await stat(fixture.directory);
    assert.equal(directoryInfo.mode & 0o777, 0o700);
  } finally {
    await fixture.cleanup();
  }
});

test("initialization is explicit and a second initialization cannot overwrite auth", async () => {
  const fixture = await createFixture();

  try {
    assert.equal(await fixture.store.load(), null);

    const auth = await fixture.store.initialize({
      registered: false,
      registrationId: 17,
      advSecretKey: "test-only-secret-value"
    });

    assert.equal(auth.creds.registered, false);
    await assert.rejects(
      fixture.store.initialize({ registered: false }),
      /already exists/
    );

    const loaded = await new EncryptedWhatsAppAuthStore({
      directory: fixture.directory,
      encryptionKey: KEY
    }).load();

    assert.equal(loaded.creds.registrationId, 17);
    assert.equal(loaded.creds.advSecretKey, "test-only-secret-value");
  } finally {
    await fixture.cleanup();
  }
});

test("stores all Signal key types supported by the pinned Baileys v7.0.2 API", async () => {
  const fixture = await createFixture();

  try {
    const auth = await fixture.store.initialize({
      registered: true,
      advSecretKey: "private-auth-material"
    });
    const entries = {
      "pre-key": {
        "1": { public: Buffer.from([1, 2]), private: Buffer.from([3, 4]) }
      },
      session: {
        "session-1": Buffer.from([5, 6, 7])
      },
      "sender-key": {
        "sender-1": Buffer.from([8, 9])
      },
      "sender-key-memory": {
        "memory-1": { "250700000000@s.whatsapp.net": true }
      },
      "app-state-sync-key": {
        "app-state-1": { keyData: Buffer.from([10, 11]) }
      },
      "app-state-sync-version": {
        "version-1": {
          version: 1,
          hash: Buffer.from([12, 13]),
          indexValueMap: {}
        }
      },
      "lid-mapping": {
        "lid-1": "250700000000@s.whatsapp.net"
      },
      "device-list": {
        "devices-1": ["250700000000:1@s.whatsapp.net"]
      },
      tctoken: {
        "token-1": { token: Buffer.from([14, 15]), timestamp: "test", senderTimestamp: 1 }
      },
      "identity-key": {
        "identity-1": Buffer.from([16, 17])
      }
    };

    assert.deepEqual(
      [...SIGNAL_KEY_TYPES].sort(),
      Object.keys(entries).sort()
    );

    await auth.keys.set(entries);

    for (const type of SIGNAL_KEY_TYPES) {
      const ids = Object.keys(entries[type]);
      const result = await auth.keys.get(type, [...ids, "missing-id"]);
      assert.deepEqual(Object.keys(result).sort(), ids.sort());
    }

    const session = await auth.keys.get("session", ["session-1"]);
    assert.deepEqual(session["session-1"], Buffer.from([5, 6, 7]));

    const appState = await auth.keys.get("app-state-sync-key", ["app-state-1"]);
    assert.ok(appState["app-state-1"].keyData instanceof Uint8Array);
    assert.deepEqual(
      Buffer.from(appState["app-state-1"].keyData),
      Buffer.from([10, 11])
    );
  } finally {
    await fixture.cleanup();
  }
});

test("encrypted vault persists credentials and Signal keys across store instances", async () => {
  const fixture = await createFixture();

  try {
    const auth = await fixture.store.initialize({
      registered: true,
      advSecretKey: "do-not-store-this-in-plaintext",
      registrationId: 123,
      routingInfo: Buffer.from([21, 22])
    });

    await auth.keys.set({
      session: { "session-1": Buffer.from([31, 32, 33]) },
      "pre-key": {
        "9": { public: Buffer.from([34]), private: Buffer.from([35]) }
      }
    });
    await fixture.store.saveCredentials(auth.creds, {
      nextPreKeyId: 10,
      lastPropHash: "updated-property-hash"
    });

    const vaultPath = join(fixture.directory, "whatsapp-auth.enc");
    const encryptedText = await readFile(vaultPath, "utf8");
    assert.equal(encryptedText.includes("do-not-store-this-in-plaintext"), false);
    assert.equal(encryptedText.includes("advSecretKey"), false);
    assert.equal(encryptedText.includes("session-1"), false);

    const directoryInfo = await stat(fixture.directory);
    const fileInfo = await stat(vaultPath);
    assert.equal(directoryInfo.mode & 0o777, 0o700);
    assert.equal(fileInfo.mode & 0o777, 0o600);

    const restoredStore = new EncryptedWhatsAppAuthStore({
      directory: fixture.directory,
      encryptionKey: KEY
    });
    const restored = await restoredStore.load();

    assert.equal(restored.creds.nextPreKeyId, 10);
    assert.equal(restored.creds.lastPropHash, "updated-property-hash");
    assert.deepEqual(
      await restored.keys.get("session", ["session-1"]),
      { "session-1": Buffer.from([31, 32, 33]) }
    );
    assert.deepEqual(
      await restored.keys.get("pre-key", ["9"]),
      { "9": { public: Buffer.from([34]), private: Buffer.from([35]) } }
    );
  } finally {
    await fixture.cleanup();
  }
});

test("credential updates retain the live creds object used by the adapter", async () => {
  const fixture = await createFixture();

  try {
    const auth = await fixture.store.initialize({
      registered: false,
      registrationId: 1
    });
    const liveCredentials = auth.creds;

    await fixture.store.saveCredentials(liveCredentials, {
      registered: true,
      registrationId: 2
    });

    assert.equal(auth.creds, liveCredentials);
    assert.equal(auth.creds.registered, true);
    assert.equal(auth.creds.registrationId, 2);
  } finally {
    await fixture.cleanup();
  }
});

test("serializes concurrent credential and Signal key writes without losing updates", async () => {
  const fixture = await createFixture();

  try {
    const auth = await fixture.store.initialize({
      registered: true,
      nextPreKeyId: 1
    });

    await Promise.all([
      auth.keys.set({ session: { "s-1": Buffer.from([1]) } }),
      auth.keys.set({ "pre-key": { "p-1": { public: Buffer.from([2]), private: Buffer.from([3]) } } }),
      fixture.store.saveCredentials(auth.creds, { nextPreKeyId: 8 })
    ]);

    const restored = await new EncryptedWhatsAppAuthStore({
      directory: fixture.directory,
      encryptionKey: KEY
    }).load();

    assert.equal(restored.creds.nextPreKeyId, 8);
    assert.deepEqual(
      await restored.keys.get("session", ["s-1"]),
      { "s-1": Buffer.from([1]) }
    );
    assert.deepEqual(
      await restored.keys.get("pre-key", ["p-1"]),
      { "p-1": { public: Buffer.from([2]), private: Buffer.from([3]) } }
    );
  } finally {
    await fixture.cleanup();
  }
});

test("null values delete individual keys and clear deletes all Signal keys", async () => {
  const fixture = await createFixture();

  try {
    const auth = await fixture.store.initialize({ registered: true });
    await auth.keys.set({
      session: {
        "keep": Buffer.from([1]),
        "remove": Buffer.from([2])
      },
      "identity-key": {
        "identity-1": Buffer.from([3])
      }
    });

    await auth.keys.set({ session: { remove: null } });
    assert.deepEqual(
      await auth.keys.get("session", ["keep", "remove"]),
      { keep: Buffer.from([1]) }
    );

    await auth.keys.clear();
    assert.deepEqual(await auth.keys.get("session", ["keep"]), {});
    assert.deepEqual(await auth.keys.get("identity-key", ["identity-1"]), {});
    assert.equal(auth.creds.registered, true);
  } finally {
    await fixture.cleanup();
  }
});

test("rejects unsupported key types and malformed Signal key updates", async () => {
  const fixture = await createFixture();

  try {
    const auth = await fixture.store.initialize({ registered: true });

    await assert.rejects(
      auth.keys.set({ "future-unknown-type": { "1": Buffer.from([1]) } }),
      /Unsupported Signal key type/
    );
    await assert.rejects(
      auth.keys.set({ session: null }),
      /Signal key entries must be objects/
    );
    await assert.rejects(
      auth.keys.get("session", ["", "valid"]),
      /non-empty strings/
    );
    await assert.rejects(
      auth.keys.set(JSON.parse('{"session":{"__proto__":"blocked"}}')),
      /safe, non-empty strings/
    );
    await assert.rejects(
      auth.keys.set(JSON.parse('{"session":{"constructor":"blocked"}}')),
      /safe, non-empty strings/
    );
  } finally {
    await fixture.cleanup();
  }
});

test("refuses to load a vault with the wrong key or modified ciphertext", async () => {
  const fixture = await createFixture();

  try {
    await fixture.store.initialize({
      registered: true,
      advSecretKey: "secret-material"
    });

    const wrongKeyStore = new EncryptedWhatsAppAuthStore({
      directory: fixture.directory,
      encryptionKey: Buffer.alloc(32, 0x33)
    });

    await assert.rejects(
      wrongKeyStore.load(),
      /encrypted with another key/
    );

    const vaultPath = join(fixture.directory, "whatsapp-auth.enc");
    const envelope = JSON.parse(await readFile(vaultPath, "utf8"));
    envelope.ciphertext = Buffer.alloc(32, 0).toString("base64");
    await import("node:fs/promises").then(({ writeFile }) =>
      writeFile(vaultPath, JSON.stringify(envelope), { mode: 0o600 })
    );

    const corruptedStore = new EncryptedWhatsAppAuthStore({
      directory: fixture.directory,
      encryptionKey: KEY
    });
    await assert.rejects(
      corruptedStore.load(),
      /corrupted or encrypted with another key/
    );
  } finally {
    await fixture.cleanup();
  }
});

test("writes leave no temporary files behind", async () => {
  const fixture = await createFixture();

  try {
    const auth = await fixture.store.initialize({ registered: true });
    await auth.keys.set({ session: { "one": Buffer.from([1]) } });

    assert.deepEqual(await readdir(fixture.directory), ["whatsapp-auth.enc"]);
  } finally {
    await fixture.cleanup();
  }
});
