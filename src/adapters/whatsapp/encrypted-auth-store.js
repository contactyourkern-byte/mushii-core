import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID
} from "node:crypto";
import { constants } from "node:fs";
import {
  chmod,
  lstat,
  mkdir,
  open,
  rename,
  rm
} from "node:fs/promises";
import { basename, resolve } from "node:path";
import { BufferJSON, proto } from "@whiskeysockets/baileys";

const FORMAT_VERSION = 1;
const CIPHER = "aes-256-gcm";
const AUTH_CONTEXT = Buffer.from("mushii-whatsapp-auth-v1", "utf8");

export const SIGNAL_KEY_TYPES = Object.freeze([
  "pre-key",
  "session",
  "sender-key",
  "sender-key-memory",
  "app-state-sync-key",
  "app-state-sync-version",
  "lid-mapping",
  "device-list",
  "tctoken",
  "identity-key"
]);

const SIGNAL_KEY_TYPE_SET = new Set(SIGNAL_KEY_TYPES);
const UNSAFE_SIGNAL_KEY_IDS = new Set(["__proto__", "prototype", "constructor"]);

function assertSignalKeyId(id) {
  if (
    typeof id !== "string" ||
    id.length === 0 ||
    UNSAFE_SIGNAL_KEY_IDS.has(id)
  ) {
    throw new TypeError("Signal key IDs must be safe, non-empty strings.");
  }
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function cloneValue(value) {
  const serialized = JSON.stringify(value, BufferJSON.replacer);
  if (typeof serialized !== "string") {
    throw new TypeError("WhatsApp auth state contains a non-serializable value.");
  }
  return JSON.parse(serialized, BufferJSON.reviver);
}

function normalizeEncryptionKey(value) {
  let key;

  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    key = Buffer.from(value);
  } else if (typeof value === "string") {
    const encoded = value;
    key = Buffer.from(encoded, "base64");
    if (
      !/^[A-Za-z0-9+/]{43}=$/.test(encoded) ||
      key.toString("base64") !== encoded
    ) {
      throw new TypeError("encryptionKey must be a canonical base64-encoded 32-byte key.");
    }
  } else {
    throw new TypeError("encryptionKey must be a 32-byte Buffer, Uint8Array or base64 string.");
  }

  if (key.length !== 32) {
    throw new TypeError("encryptionKey must contain exactly 32 bytes.");
  }

  return key;
}

function assertAuthState(value) {
  if (!isRecord(value) || !isRecord(value.creds) || !isRecord(value.keys)) {
    throw new Error("WhatsApp auth vault has an invalid state shape.");
  }

  for (const [type, entries] of Object.entries(value.keys)) {
    if (!SIGNAL_KEY_TYPE_SET.has(type) || !isRecord(entries)) {
      throw new Error("WhatsApp auth vault contains an unsupported Signal key type.");
    }
    for (const id of Object.keys(entries)) {
      if (UNSAFE_SIGNAL_KEY_IDS.has(id) || id.length === 0) {
        throw new Error("WhatsApp auth vault contains an unsafe Signal key ID.");
      }
    }
  }
}

function decodeBase64Field(value, expectedLength = null) {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(value)
  ) {
    throw new Error("Invalid encrypted vault envelope.");
  }

  const decoded = Buffer.from(value, "base64");
  if (
    decoded.toString("base64") !== value ||
    (expectedLength !== null && decoded.length !== expectedLength)
  ) {
    throw new Error("Invalid encrypted vault envelope.");
  }

  return decoded;
}

export class EncryptedWhatsAppAuthStore {
  #directory;
  #filePath;
  #key;
  #state = null;
  #authState = null;
  #loaded = false;
  #loadPromise = null;
  #writeQueue = Promise.resolve();

  constructor({
    directory,
    encryptionKey,
    filename = "whatsapp-auth.enc"
  } = {}) {
    if (typeof directory !== "string" || directory.trim() === "") {
      throw new TypeError("directory must be a non-empty path.");
    }
    if (
      typeof filename !== "string" ||
      filename.trim() === "" ||
      basename(filename) !== filename ||
      filename === "." ||
      filename === ".."
    ) {
      throw new TypeError("filename must be a plain file name.");
    }

    this.#directory = resolve(directory);
    this.#filePath = resolve(this.#directory, filename);
    this.#key = normalizeEncryptionKey(encryptionKey);
  }

  async load() {
    if (this.#loaded) return this.#authState;
    if (this.#loadPromise) return this.#loadPromise;

    const pending = this.#enqueue(async () => {
      await this.#ensureDirectory();
      const stored = await this.#readVault();

      if (!stored) {
        this.#loaded = true;
        return null;
      }

      assertAuthState(stored);
      this.#state = stored;
      this.#authState = this.#createAuthState();
      this.#loaded = true;
      return this.#authState;
    });

    this.#loadPromise = pending;
    try {
      return await pending;
    } finally {
      if (this.#loadPromise === pending) this.#loadPromise = null;
    }
  }

  // Explicit only: callers must choose when a new WhatsApp identity is created.
  // This store never generates credentials or starts pairing by itself.
  async initialize(credentials) {
    if (!isRecord(credentials)) {
      throw new TypeError("Initial WhatsApp credentials must be an object.");
    }

    if (this.#loadPromise) {
      await this.#loadPromise;
    }
    if (!this.#loaded) {
      await this.load();
    }
    if (this.#state) {
      throw new Error("WhatsApp auth state already exists; refusing to overwrite it.");
    }

    return this.#enqueue(async () => {
      await this.#ensureDirectory();
      const existing = await this.#readVault();
      if (existing) {
        throw new Error("WhatsApp auth state already exists; load it instead.");
      }

      const next = {
        creds: cloneValue(credentials),
        keys: {}
      };
      assertAuthState(next);
      await this.#writeVault(next);

      this.#state = next;
      this.#authState = this.#createAuthState();
      this.#loaded = true;
      return this.#authState;
    });
  }

  async saveCredentials(credentials, update = {}) {
    if (!isRecord(credentials) || !isRecord(update)) {
      throw new TypeError("WhatsApp credential updates must be objects.");
    }

    await this.#commit((next) => {
      next.creds = {
        ...next.creds,
        ...cloneValue(credentials),
        ...cloneValue(update)
      };
    });
  }

  async #commit(mutator) {
    if (!this.#state) {
      throw new Error("WhatsApp auth state is not loaded.");
    }

    return this.#enqueue(async () => {
      const next = cloneValue(this.#state);
      mutator(next);
      assertAuthState(next);
      await this.#writeVault(next);

      // Keep the live credentials object stable: Baileys retains this reference.
      const liveCreds = this.#state.creds;
      for (const key of Object.keys(liveCreds)) {
        if (!Object.hasOwn(next.creds, key)) delete liveCreds[key];
      }
      Object.assign(liveCreds, next.creds);
      this.#state.keys = next.keys;
    });
  }

  #createAuthState() {
    return {
      creds: this.#state.creds,
      keys: this.#createKeyStore()
    };
  }

  #createKeyStore() {
    return {
      get: async (type, ids) => {
        this.#assertKeyType(type);
        if (!Array.isArray(ids)) {
          throw new TypeError("Signal key IDs must be provided as an array.");
        }
        for (const id of ids) assertSignalKeyId(id);
        if (!this.#state) {
          throw new Error("WhatsApp auth state is not loaded.");
        }

        const entries = this.#state.keys[type] ?? {};
        const result = {};

        for (const id of ids) {
          if (!Object.hasOwn(entries, id)) continue;
          const value = cloneValue(entries[id]);
          result[id] = type === "app-state-sync-key"
            ? proto.Message.AppStateSyncKeyData.fromObject(value)
            : value;
        }

        return result;
      },

      set: async (data) => {
        if (!isRecord(data)) {
          throw new TypeError("Signal key updates must be an object.");
        }

        const updates = Object.entries(data);
        for (const [type, entries] of updates) {
          this.#assertKeyType(type);
          if (!isRecord(entries)) {
            throw new TypeError("Signal key entries must be objects.");
          }
          for (const [id, value] of Object.entries(entries)) {
            assertSignalKeyId(id);
            if (value === undefined) {
              throw new TypeError("Signal key values must be defined or null.");
            }
          }
        }

        if (updates.length === 0) return;

        await this.#commit((next) => {
          for (const [type, entries] of updates) {
            next.keys[type] ??= {};
            for (const [id, value] of Object.entries(entries)) {
              if (value === null) {
                delete next.keys[type][id];
              } else {
                next.keys[type][id] = cloneValue(value);
              }
            }
            if (Object.keys(next.keys[type]).length === 0) {
              delete next.keys[type];
            }
          }
        });
      },

      clear: async () => {
        await this.#commit((next) => {
          next.keys = {};
        });
      }
    };
  }

  #assertKeyType(type) {
    if (!SIGNAL_KEY_TYPE_SET.has(type)) {
      throw new TypeError("Unsupported Signal key type for the pinned Baileys version.");
    }
  }

  async #ensureDirectory() {
    await mkdir(this.#directory, { recursive: true, mode: 0o700 });

    const info = await lstat(this.#directory);
    if (!info.isDirectory() || info.isSymbolicLink()) {
      throw new Error("WhatsApp auth directory must be a real directory.");
    }

    await chmod(this.#directory, 0o700);
  }

  async #readVault() {
    let handle;

    try {
      const pathInfo = await lstat(this.#filePath);
      if (pathInfo.isSymbolicLink() || !pathInfo.isFile()) {
        throw new Error("WhatsApp auth vault must be a regular file.");
      }

      const noFollow = constants.O_NOFOLLOW ?? 0;
      handle = await open(this.#filePath, constants.O_RDONLY | noFollow);

      const fileInfo = await handle.stat();
      if (!fileInfo.isFile()) {
        throw new Error("WhatsApp auth vault must be a regular file.");
      }

      await handle.chmod(0o600);
      const envelopeText = await handle.readFile({ encoding: "utf8" });
      return this.#decrypt(envelopeText);
    } catch (error) {
      if (error?.code === "ENOENT") return null;
      if (error?.message === "WhatsApp auth vault must be a regular file.") throw error;
      throw new Error("WhatsApp auth vault is unreadable, corrupted or encrypted with another key; refusing to continue.");
    } finally {
      await handle?.close().catch(() => {});
    }
  }

  #encrypt(state) {
    const iv = randomBytes(12);
    const cipher = createCipheriv(CIPHER, this.#key, iv);
    cipher.setAAD(AUTH_CONTEXT);

    const plaintext = JSON.stringify(state, BufferJSON.replacer);
    const encrypted = Buffer.concat([
      cipher.update(plaintext, "utf8"),
      cipher.final()
    ]);

    return JSON.stringify({
      version: FORMAT_VERSION,
      cipher: CIPHER,
      iv: iv.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
      ciphertext: encrypted.toString("base64")
    });
  }

  #decrypt(envelopeText) {
    try {
      const envelope = JSON.parse(envelopeText);
      if (
        !isRecord(envelope) ||
        envelope.version !== FORMAT_VERSION ||
        envelope.cipher !== CIPHER
      ) {
        throw new Error("Unsupported encrypted vault format.");
      }

      const iv = decodeBase64Field(envelope.iv, 12);
      const tag = decodeBase64Field(envelope.tag, 16);
      const ciphertext = decodeBase64Field(envelope.ciphertext);

      const decipher = createDecipheriv(CIPHER, this.#key, iv);
      decipher.setAAD(AUTH_CONTEXT);
      decipher.setAuthTag(tag);

      const plaintext = Buffer.concat([
        decipher.update(ciphertext),
        decipher.final()
      ]).toString("utf8");

      const state = JSON.parse(plaintext, BufferJSON.reviver);
      assertAuthState(state);
      return state;
    } catch {
      throw new Error("WhatsApp auth vault is unreadable, corrupted or encrypted with another key; refusing to continue.");
    }
  }

  async #writeVault(state) {
    await this.#ensureDirectory();

    const envelope = this.#encrypt(state);
    const temporaryPath = this.#filePath + "." + process.pid + "." + randomUUID() + ".tmp";
    let handle;

    try {
      handle = await open(temporaryPath, "wx", 0o600);
      await handle.writeFile(envelope, { encoding: "utf8" });
      await handle.sync();
      await handle.close();
      handle = null;

      await rename(temporaryPath, this.#filePath);
      await chmod(this.#filePath, 0o600);

      // Persist the directory entry where supported.
      let directoryHandle;
      try {
        directoryHandle = await open(this.#directory, constants.O_RDONLY);
        await directoryHandle.sync();
      } catch {
        // Some platforms do not allow fsync on directory handles.
      } finally {
        await directoryHandle?.close().catch(() => {});
      }
    } finally {
      await handle?.close().catch(() => {});
      await rm(temporaryPath, { force: true }).catch(() => {});
    }
  }

  #enqueue(operation) {
    const pending = this.#writeQueue.then(operation, operation);
    this.#writeQueue = pending.then(
      () => undefined,
      () => undefined
    );
    return pending;
  }
}
