import { createHash, randomUUID } from "node:crypto";
import {
  chmod,
  lstat,
  mkdir,
  open,
  readFile,
  rename,
  rm
} from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import {
  MAX_NOTES_PER_OWNER,
  normalizeNoteTitle,
  validateNoteContent
} from "./note-utils.js";

const STORE_VERSION = 1;
const DIRECT_JID_PATTERN = /^\d{5,20}@(s\.whatsapp\.net|lid)$/;

function assertDirectJid(value, field = "ownerJid") {
  if (typeof value !== "string" || !DIRECT_JID_PATTERN.test(value)) {
    throw new TypeError(field + " must be a direct private-chat JID.");
  }
}

function ownerHash(ownerJid) {
  return createHash("sha256").update(ownerJid, "utf8").digest("hex");
}

function cloneNote(note) {
  return {
    id: note.id,
    title: note.title,
    content: note.content,
    createdAt: note.createdAt,
    updatedAt: note.updatedAt
  };
}

function validateStoredNotes(parsed) {
  if (!parsed || parsed.version !== STORE_VERSION || !Array.isArray(parsed.notes)) {
    throw new Error("Note storage has an unsupported format; no data was changed.");
  }
  if (parsed.notes.length > MAX_NOTES_PER_OWNER) {
    throw new Error("Note storage exceeds the supported note limit; no data was changed.");
  }

  const keys = new Set();
  for (const note of parsed.notes) {
    if (!note || typeof note !== "object" || Array.isArray(note)) {
      throw new Error("Note storage contains invalid records; no data was changed.");
    }
    if (typeof note.id !== "string" || !/^[a-f0-9-]{36}$/i.test(note.id)) {
      throw new Error("Note storage contains an invalid note id; no data was changed.");
    }
    if (typeof note.title !== "string" || normalizeNoteTitle(note.title) !== note.title) {
      throw new Error("Note storage contains an invalid title; no data was changed.");
    }
    validateNoteContent(note.content);
    if (!Number.isSafeInteger(note.createdAt) || !Number.isSafeInteger(note.updatedAt) ||
        note.updatedAt < note.createdAt) {
      throw new Error("Note storage contains invalid timestamps; no data was changed.");
    }
    if (keys.has(note.title)) {
      throw new Error("Note storage contains duplicate titles; no data was changed.");
    }
    keys.add(note.title);
  }
}

export class JsonNoteStore {
  #queues = new Map();

  constructor({ directory = "./data/private/notes", clock = Date.now, idFactory = randomUUID } = {}) {
    if (typeof directory !== "string" || directory.trim() === "") {
      throw new TypeError("A private notes directory is required.");
    }
    if (typeof clock !== "function" || typeof idFactory !== "function") {
      throw new TypeError("clock and idFactory must be functions.");
    }

    this.directory = resolve(directory);
    this.clock = clock;
    this.idFactory = idFactory;
  }

  #filePath(ownerJid) {
    assertDirectJid(ownerJid);
    return join(this.directory, ownerHash(ownerJid) + ".json");
  }

  #exclusive(ownerJid, operation) {
    const key = ownerHash(ownerJid);
    const previous = this.#queues.get(key) ?? Promise.resolve();
    const pending = previous.then(operation, operation);
    const settled = pending.then(() => undefined, () => undefined);
    this.#queues.set(key, settled);
    return pending.finally(() => {
      if (this.#queues.get(key) === settled) this.#queues.delete(key);
    });
  }

  async #ensureDirectory() {
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    const metadata = await lstat(this.directory);
    if (!metadata.isDirectory() || metadata.isSymbolicLink()) {
      throw new Error("Private notes storage must be a real directory.");
    }
    await chmod(this.directory, 0o700);
  }

  async #read(ownerJid) {
    const filePath = this.#filePath(ownerJid);
    let metadata;

    try {
      metadata = await lstat(filePath);
    } catch (error) {
      if (error?.code === "ENOENT") return [];
      throw error;
    }

    if (!metadata.isFile() || metadata.isSymbolicLink()) {
      throw new Error("Private note storage must be a regular file; no data was changed.");
    }

    let parsed;
    try {
      parsed = JSON.parse(await readFile(filePath, "utf8"));
      validateStoredNotes(parsed);
    } catch {
      throw new Error("Private note storage is unreadable, corrupt or invalid; no data was changed.");
    }

    return parsed.notes.map(cloneNote);
  }

  async #write(ownerJid, notes) {
    await this.#ensureDirectory();

    const filePath = this.#filePath(ownerJid);
    const temporaryPath = join(
      this.directory,
      "." + basename(filePath) + "." + randomUUID() + ".tmp"
    );
    const handle = await open(temporaryPath, "wx", 0o600);

    try {
      await handle.writeFile(JSON.stringify({
        version: STORE_VERSION,
        notes
      }, null, 2), "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }

    try {
      await rename(temporaryPath, filePath);
      await chmod(filePath, 0o600);
    } finally {
      await rm(temporaryPath, { force: true }).catch(() => {});
    }
  }

  async list(ownerJid) {
    assertDirectJid(ownerJid);
    return this.#exclusive(ownerJid, async () => {
      const notes = await this.#read(ownerJid);
      return notes.sort((a, b) => b.updatedAt - a.updatedAt).map(cloneNote);
    });
  }

  async get(ownerJid, title) {
    assertDirectJid(ownerJid);
    const key = normalizeNoteTitle(title);
    return this.#exclusive(ownerJid, async () => {
      const note = (await this.#read(ownerJid)).find((item) => item.title === key);
      return note ? cloneNote(note) : null;
    });
  }

  async create(ownerJid, title, content) {
    assertDirectJid(ownerJid);
    const key = normalizeNoteTitle(title);
    const body = validateNoteContent(content);

    return this.#exclusive(ownerJid, async () => {
      const notes = await this.#read(ownerJid);
      if (notes.some((note) => note.title === key)) {
        throw new Error("A note with this title already exists. Use updatenote to change it.");
      }
      if (notes.length >= MAX_NOTES_PER_OWNER) {
        throw new RangeError("You have reached the limit of 100 saved notes.");
      }

      const now = this.clock();
      if (!Number.isSafeInteger(now) || now < 0) {
        throw new RangeError("Note timestamp is invalid.");
      }
      const note = {
        id: this.idFactory(),
        title: key,
        content: body,
        createdAt: now,
        updatedAt: now
      };
      if (typeof note.id !== "string" || !/^[a-f0-9-]{36}$/i.test(note.id)) {
        throw new TypeError("Note id factory returned an invalid id.");
      }

      notes.push(note);
      await this.#write(ownerJid, notes);
      return cloneNote(note);
    });
  }

  async update(ownerJid, title, content) {
    assertDirectJid(ownerJid);
    const key = normalizeNoteTitle(title);
    const body = validateNoteContent(content);

    return this.#exclusive(ownerJid, async () => {
      const notes = await this.#read(ownerJid);
      const note = notes.find((item) => item.title === key);
      if (!note) return null;

      const updatedAt = this.clock();
      if (!Number.isSafeInteger(updatedAt) || updatedAt < note.createdAt) {
        throw new RangeError("Note timestamp is invalid.");
      }
      note.content = body;
      note.updatedAt = updatedAt;
      await this.#write(ownerJid, notes);
      return cloneNote(note);
    });
  }

  async delete(ownerJid, title) {
    assertDirectJid(ownerJid);
    const key = normalizeNoteTitle(title);

    return this.#exclusive(ownerJid, async () => {
      const notes = await this.#read(ownerJid);
      const index = notes.findIndex((note) => note.title === key);
      if (index < 0) return false;
      notes.splice(index, 1);
      await this.#write(ownerJid, notes);
      return true;
    });
  }

  async deleteAll(ownerJid) {
    assertDirectJid(ownerJid);
    return this.#exclusive(ownerJid, async () => {
      const existing = await this.#read(ownerJid);
      if (existing.length === 0) return 0;
      await this.#write(ownerJid, []);
      return existing.length;
    });
  }
}

export { normalizeNoteTitle };
