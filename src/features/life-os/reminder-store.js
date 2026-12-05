import { randomUUID } from "node:crypto";
import {
  chmod,
  lstat,
  mkdir,
  open,
  readFile,
  rename,
  rm
} from "node:fs/promises";
import { basename, dirname, resolve, join } from "node:path";

const STORE_VERSION = 1;
const DIRECT_JID_PATTERN = /^\d{5,20}@(s\.whatsapp\.net|lid)$/;

function assertDirectJid(value, field) {
  if (typeof value !== "string" || !DIRECT_JID_PATTERN.test(value)) {
    throw new TypeError(field + " must be a direct private-chat JID.");
  }
}

function assertRecord(record) {
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    throw new TypeError("Reminder record must be an object.");
  }
  if (typeof record.id !== "string" || !/^[a-f0-9-]{36}$/i.test(record.id)) {
    throw new TypeError("Reminder id is invalid.");
  }
  assertDirectJid(record.ownerJid, "ownerJid");
  assertDirectJid(record.chatJid, "chatJid");
  if (typeof record.text !== "string" || record.text.trim() === "" || record.text.length > 500) {
    throw new TypeError("Reminder text must contain 1 to 500 characters.");
  }
  if (!Number.isSafeInteger(record.createdAt) || !Number.isSafeInteger(record.dueAt) ||
      record.dueAt <= record.createdAt) {
    throw new TypeError("Reminder timestamps are invalid.");
  }
}

function cloneRecord(record) {
  return {
    id: record.id,
    ownerJid: record.ownerJid,
    chatJid: record.chatJid,
    text: record.text,
    createdAt: record.createdAt,
    dueAt: record.dueAt
  };
}

export class JsonReminderStore {
  #records = null;
  #queue = Promise.resolve();

  constructor({ filePath, maxPerOwner = 20 } = {}) {
    if (typeof filePath !== "string" || filePath.trim() === "") {
      throw new TypeError("A reminder store filePath is required.");
    }
    if (!Number.isInteger(maxPerOwner) || maxPerOwner < 1 || maxPerOwner > 100) {
      throw new RangeError("maxPerOwner must be an integer from 1 to 100.");
    }

    this.filePath = resolve(filePath);
    this.directory = dirname(this.filePath);
    this.maxPerOwner = maxPerOwner;
  }

  #exclusive(operation) {
    const pending = this.#queue.then(operation, operation);
    this.#queue = pending.then(() => undefined, () => undefined);
    return pending;
  }

  async #load() {
    if (this.#records !== null) return;

    let metadata;
    try {
      metadata = await lstat(this.filePath);
    } catch (error) {
      if (error?.code === "ENOENT") {
        this.#records = [];
        return;
      }
      throw error;
    }

    if (!metadata.isFile() || metadata.isSymbolicLink()) {
      throw new Error("Reminder storage must be a regular file; no data was changed.");
    }

    let parsed;
    try {
      parsed = JSON.parse(await readFile(this.filePath, "utf8"));
    } catch {
      throw new Error("Reminder storage is unreadable or malformed; no data was changed.");
    }

    if (!parsed || parsed.version !== STORE_VERSION || !Array.isArray(parsed.reminders)) {
      throw new Error("Reminder storage has an unsupported format; no data was changed.");
    }

    try {
      for (const record of parsed.reminders) assertRecord(record);
    } catch {
      throw new Error("Reminder storage contains invalid records; no data was changed.");
    }

    this.#records = parsed.reminders.map(cloneRecord);
  }

  async #persist() {
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    const directoryMetadata = await lstat(this.directory);
    if (!directoryMetadata.isDirectory() || directoryMetadata.isSymbolicLink()) {
      throw new Error("Reminder storage directory must be a real directory.");
    }
    await chmod(this.directory, 0o700);

    const temporaryPath = join(
      this.directory,
      "." + basename(this.filePath) + "." + randomUUID() + ".tmp"
    );
    const handle = await open(temporaryPath, "wx", 0o600);

    try {
      await handle.writeFile(JSON.stringify({
        version: STORE_VERSION,
        reminders: this.#records
      }, null, 2), "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }

    try {
      await rename(temporaryPath, this.filePath);
      await chmod(this.filePath, 0o600);
    } finally {
      await rm(temporaryPath, { force: true }).catch(() => {});
    }
  }

  async listAll() {
    return this.#exclusive(async () => {
      await this.#load();
      return this.#records.map(cloneRecord);
    });
  }

  async listForOwner(ownerJid) {
    assertDirectJid(ownerJid, "ownerJid");
    return this.#exclusive(async () => {
      await this.#load();
      return this.#records
        .filter((record) => record.ownerJid === ownerJid)
        .map(cloneRecord)
        .sort((left, right) => left.dueAt - right.dueAt);
    });
  }

  async create(record) {
    assertRecord(record);
    return this.#exclusive(async () => {
      await this.#load();

      if (this.#records.some((item) => item.id === record.id)) {
        throw new Error("A reminder with this id already exists.");
      }

      const ownerCount = this.#records.filter((item) => item.ownerJid === record.ownerJid).length;
      if (ownerCount >= this.maxPerOwner) {
        throw new RangeError("The active reminder limit has been reached.");
      }

      this.#records.push(cloneRecord(record));
      try {
        await this.#persist();
      } catch (error) {
        this.#records.pop();
        throw error;
      }

      return cloneRecord(record);
    });
  }

  async delete(id, ownerJid) {
    if (typeof id !== "string" || id.length === 0) {
      throw new TypeError("A reminder id is required.");
    }
    assertDirectJid(ownerJid, "ownerJid");

    return this.#exclusive(async () => {
      await this.#load();
      const index = this.#records.findIndex(
        (record) => record.id === id && record.ownerJid === ownerJid
      );
      if (index === -1) return false;

      const [removed] = this.#records.splice(index, 1);
      try {
        await this.#persist();
      } catch (error) {
        this.#records.splice(index, 0, removed);
        throw error;
      }
      return true;
    });
  }
}

export function createDefaultReminderStore() {
  return new JsonReminderStore({ filePath: "./data/private/reminders.json" });
}
