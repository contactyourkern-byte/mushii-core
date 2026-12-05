import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import {
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EventBus } from "../src/core/event-bus.js";
import { CommandRegistry } from "../src/features/private-chat/command-registry.js";
import {
  PrivateChatCommandEngine
} from "../src/features/private-chat/command-engine.js";
import {
  normalizeNoteTitle,
  validateNoteContent
} from "../src/features/life-os/note-utils.js";
import { JsonNoteStore } from "../src/features/life-os/note-store.js";
import { createNoteCommands } from "../src/features/life-os/note-commands.js";

const OWNER_A = "250788123456@s.whatsapp.net";
const OWNER_B = "250788999999@lid";

async function makeTempStore(t, options = {}) {
  const root = await mkdtemp(join(tmpdir(), "mushii-notes-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = join(root, "private", "notes");
  const store = new JsonNoteStore({ directory, ...options });
  return { root, directory, store };
}

test("note title normalization preserves the familiar lowercase underscore convention", () => {
  assert.equal(normalizeNoteTitle(" Shopping List "), "shopping_list");
  assert.equal(normalizeNoteTitle("MY   Study Plan"), "my_study_plan");
  assert.equal(normalizeNoteTitle("  Café Notes  "), "café_notes");
  assert.equal(normalizeNoteTitle("x".repeat(50)), "x".repeat(40));
  assert.throws(() => normalizeNoteTitle("   "), /at least one letter or number/i);
  assert.throws(() => normalizeNoteTitle("!!!"), /at least one letter or number/i);
  assert.throws(() => normalizeNoteTitle("bad\u0000title"), /control characters/i);
});

test("note content validation rejects empty, oversized and unsupported control characters", () => {
  assert.equal(validateNoteContent("  remember this  "), "remember this");
  assert.throws(() => validateNoteContent("  "), /cannot be empty/i);
  assert.throws(() => validateNoteContent("x".repeat(10_001)), /10,000 characters/i);
  assert.throws(() => validateNoteContent("bad\u0007text"), /control characters/i);
});

test("notes are stored per owner in hashed filenames with private file permissions", async (t) => {
  const { directory, store } = await makeTempStore(t);
  const note = await store.create(OWNER_A, "Shopping list", "Milk, bread, eggs");

  const files = await readdir(directory);
  const expectedName = createHash("sha256").update(OWNER_A, "utf8").digest("hex") + ".json";
  assert.deepEqual(files, [expectedName]);
  assert.equal(files.some((file) => file.includes("250788123456")), false);

  const fileMetadata = await stat(join(directory, expectedName));
  const directoryMetadata = await stat(directory);
  assert.equal(fileMetadata.mode & 0o777, 0o600);
  assert.equal(directoryMetadata.mode & 0o777, 0o700);

  const otherOwner = await store.list(OWNER_B);
  assert.deepEqual(otherOwner, []);
  assert.deepEqual(await store.list(OWNER_A), [note]);
});

test("notes support create, get, list, update, delete and delete-all", async (t) => {
  let now = 1_700_000_000_000;
  const { store } = await makeTempStore(t, { clock: () => now });

  const created = await store.create(OWNER_A, "Study Plan", "Read chapter one");
  assert.equal(created.title, "study_plan");
  assert.equal((await store.get(OWNER_A, "STUDY PLAN")).content, "Read chapter one");
  assert.deepEqual((await store.list(OWNER_A)).map((note) => note.title), ["study_plan"]);

  now += 60_000;
  const updated = await store.update(OWNER_A, "study plan", "Read chapters one and two");
  assert.equal(updated.content, "Read chapters one and two");
  assert.equal(updated.createdAt, created.createdAt);
  assert.equal(updated.updatedAt, now);

  assert.equal(await store.update(OWNER_A, "missing", "Nothing"), null);
  assert.equal(await store.delete(OWNER_A, "missing"), false);
  assert.equal(await store.delete(OWNER_A, "study plan"), true);
  assert.equal(await store.get(OWNER_A, "study plan"), null);

  await store.create(OWNER_A, "One", "first");
  await store.create(OWNER_A, "Two", "second");
  assert.equal(await store.deleteAll(OWNER_A), 2);
  assert.equal(await store.deleteAll(OWNER_A), 0);
  assert.deepEqual(await store.list(OWNER_A), []);
});

test("note store rejects duplicate titles and enforces the per-owner count limit", async (t) => {
  const { store } = await makeTempStore(t);
  for (let index = 0; index < 100; index += 1) {
    await store.create(OWNER_A, "note-" + index, "content");
  }

  await assert.rejects(
    store.create(OWNER_A, "NOTE-1", "duplicate"),
    /already exists/i
  );
  await assert.rejects(
    store.create(OWNER_A, "note-100", "overflow"),
    /limit of 100/i
  );
  await store.create(OWNER_B, "note-100", "separate owner");
  assert.equal((await store.list(OWNER_B)).length, 1);
});

test("note store serializes concurrent writes for the same owner", async (t) => {
  const { store } = await makeTempStore(t);
  const operations = Array.from({ length: 12 }, (_, index) =>
    store.create(OWNER_A, "parallel-" + index, "note " + index)
  );
  const created = await Promise.all(operations);

  assert.equal(created.length, 12);
  assert.equal((await store.list(OWNER_A)).length, 12);
});

test("a new store instance recovers persisted notes and never silently resets corrupt data", async (t) => {
  const { directory, store } = await makeTempStore(t);
  await store.create(OWNER_A, "important", "Keep this content");
  const fileName = (await readdir(directory))[0];
  const filePath = join(directory, fileName);
  const contentBeforeCorruption = await readFile(filePath, "utf8");

  const reopened = new JsonNoteStore({ directory });
  assert.equal((await reopened.get(OWNER_A, "important")).content, "Keep this content");

  await writeFile(filePath, "{broken json", { mode: 0o600 });
  const broken = new JsonNoteStore({ directory });
  await assert.rejects(broken.list(OWNER_A), /unreadable, corrupt or invalid/i);
  assert.equal(await readFile(filePath, "utf8"), "{broken json");
  assert.notEqual(contentBeforeCorruption, "{broken json");
});

test("note store rejects group, broadcast, Status and newsletter identities", async (t) => {
  const { store } = await makeTempStore(t);
  for (const jid of [
    "123456@g.us",
    "status@broadcast",
    "123456@broadcast",
    "123456@newsletter",
    "123456@c.us"
  ]) {
    await assert.rejects(store.list(jid), /direct private-chat JID/i);
  }
});

test("note commands register legacy personal aliases and support complete private workflows", async (t) => {
  const { store } = await makeTempStore(t);
  const registry = new CommandRegistry();
  createNoteCommands(registry, { store, timezone: "Africa/Kigali" });

  assert.equal(registry.resolve("savenote").name, "addnote");
  assert.equal(registry.resolve("getnotes").name, "notes");
  assert.equal(registry.resolve("editnote").name, "updatenote");
  assert.equal(registry.resolve("deletenote").name, "delnote");

  const engine = new PrivateChatCommandEngine({
    eventBus: new EventBus(),
    registry
  });
  const context = {
    kind: "private",
    chatJid: OWNER_A,
    senderJid: OWNER_A
  };

  const saved = await engine.handle({
    ...context,
    text: ".addnote shopping list | Milk, bread, eggs"
  });
  assert.equal(saved.status, "executed");
  assert.equal(saved.result.status, "saved");

  const listed = await engine.handle({ ...context, text: ".getnotes" });
  assert.equal(listed.result.status, "listed");
  assert.match(listed.result.text, /shopping_list/);

  const read = await engine.handle({ ...context, text: ".getnote shopping list" });
  assert.equal(read.result.status, "found");
  assert.equal(read.result.content, "Milk, bread, eggs");

  const updated = await engine.handle({
    ...context,
    text: ".updatenote shopping list | Milk, bread, eggs, coffee"
  });
  assert.equal(updated.result.status, "updated");

  const otherUser = await engine.handle({
    kind: "private",
    chatJid: OWNER_B,
    senderJid: OWNER_B,
    text: ".getnote shopping list"
  });
  assert.equal(otherUser.result.error, "not-found");

  const removed = await engine.handle({ ...context, text: ".deletenote shopping list" });
  assert.equal(removed.result.status, "deleted");
});

test("note commands reject group context and require confirmation before deleting all notes", async (t) => {
  const { store } = await makeTempStore(t);
  const registry = new CommandRegistry();
  createNoteCommands(registry, { store });
  const engine = new PrivateChatCommandEngine({ eventBus: new EventBus(), registry });

  const group = await engine.handle({
    kind: "group",
    chatJid: "123456@g.us",
    senderJid: OWNER_A,
    text: ".addnote test | should not save"
  });
  assert.equal(group.status, "ignored");

  const forgedPrivateGroup = await engine.handle({
    kind: "private",
    chatJid: "123456@g.us",
    senderJid: OWNER_A,
    text: ".addnote test | should not save"
  });
  assert.equal(forgedPrivateGroup.result.error, "private-only");

  await store.create(OWNER_A, "one", "first");
  await store.create(OWNER_A, "two", "second");

  const confirmation = await registry.resolve("delallnotes").execute({
    args: [],
    senderJid: OWNER_A,
    chatJid: OWNER_A
  });
  assert.equal(confirmation.status, "confirmation-required");
  assert.equal((await store.list(OWNER_A)).length, 2);

  const cleared = await registry.resolve("delallnotes").execute({
    args: ["confirm"],
    senderJid: OWNER_A,
    chatJid: OWNER_A
  });
  assert.equal(cleared.status, "cleared");
  assert.equal(cleared.deletedCount, 2);
});

test("note commands return safe usage and validation errors", async (t) => {
  const { store } = await makeTempStore(t);
  const registry = new CommandRegistry();
  createNoteCommands(registry, { store });

  const context = { senderJid: OWNER_A, chatJid: OWNER_A };
  const addUsage = await registry.resolve("addnote").execute({
    ...context,
    rawArgs: "missing separator"
  });
  assert.equal(addUsage.error, "usage");

  const emptyNote = await registry.resolve("addnote").execute({
    ...context,
    rawArgs: "empty |   "
  });
  assert.equal(emptyNote.error, "usage");

  const tooLong = await registry.resolve("addnote").execute({
    ...context,
    rawArgs: "large | " + "x".repeat(10_001)
  });
  assert.equal(tooLong.error, "usage");

  const readMissing = await registry.resolve("getnote").execute({
    ...context,
    args: ["missing"]
  });
  assert.equal(readMissing.error, "not-found");

  const deleteMissing = await registry.resolve("delnote").execute({
    ...context,
    args: ["missing"]
  });
  assert.equal(deleteMissing.error, "not-found");
});
