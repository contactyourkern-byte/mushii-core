import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { EventBus } from "../src/core/event-bus.js";
import { CommandRegistry } from "../src/features/private-chat/command-registry.js";
import {
  PrivateChatCommandEngine
} from "../src/features/private-chat/command-engine.js";
import {
  MAX_REMINDER_DELAY_MS,
  MIN_REMINDER_DELAY_MS,
  formatReminderDuration,
  parseReminderDelay
} from "../src/features/life-os/reminder-time.js";
import { JsonReminderStore } from "../src/features/life-os/reminder-store.js";
import {
  REMINDER_DUE_EVENT,
  ReminderService
} from "../src/features/life-os/reminder-service.js";
import {
  createReminderCommands
} from "../src/features/life-os/reminder-commands.js";

const OWNER_A = "250788123456@s.whatsapp.net";
const OWNER_B = "250788999999@lid";

function makeRecord(overrides = {}) {
  const createdAt = 1_000_000;
  return {
    id: randomUUID(),
    ownerJid: OWNER_A,
    chatJid: OWNER_A,
    text: "Call home",
    createdAt,
    dueAt: createdAt + 10_000,
    ...overrides
  };
}

class MemoryReminderStore {
  constructor({ maxPerOwner = 20 } = {}) {
    this.records = [];
    this.maxPerOwner = maxPerOwner;
  }

  async listAll() {
    return this.records.map((item) => ({ ...item }));
  }

  async listForOwner(ownerJid) {
    return this.records
      .filter((item) => item.ownerJid === ownerJid)
      .map((item) => ({ ...item }))
      .sort((a, b) => a.dueAt - b.dueAt);
  }

  async create(record) {
    if (this.records.some((item) => item.id === record.id)) {
      throw new Error("duplicate reminder");
    }
    if (this.records.filter((item) => item.ownerJid === record.ownerJid).length >= this.maxPerOwner) {
      throw new RangeError("The active reminder limit has been reached.");
    }
    this.records.push({ ...record });
    return { ...record };
  }

  async delete(id, ownerJid) {
    const index = this.records.findIndex(
      (item) => item.id === id && item.ownerJid === ownerJid
    );
    if (index < 0) return false;
    this.records.splice(index, 1);
    return true;
  }
}

function makeFakeTimers(initialTime = 1_000_000) {
  let now = initialTime;
  let nextId = 1;
  const timers = new Map();

  return {
    clock: () => now,
    setTimer(callback, delay) {
      const timer = {
        id: nextId++,
        at: now + delay,
        callback,
        unref() {}
      };
      timers.set(timer.id, timer);
      return timer;
    },
    clearTimer(timer) {
      timers.delete(timer.id);
    },
    get pendingCount() {
      return timers.size;
    },
    async advance(milliseconds) {
      now += milliseconds;
      while (true) {
        const due = [...timers.values()]
          .filter((timer) => timer.at <= now)
          .sort((left, right) => left.at - right.at || left.id - right.id)[0];
        if (!due) break;
        timers.delete(due.id);
        await due.callback();
      }
    }
  };
}

function createService({ store = new MemoryReminderStore(), eventBus = new EventBus(), timers = makeFakeTimers(), retryDelayMs = 60_000 } = {}) {
  const service = new ReminderService({
    store,
    eventBus,
    clock: timers.clock,
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
    retryDelayMs
  });
  return { service, store, eventBus, timers };
}

test("relative reminder times parse only supported units and bounds", () => {
  assert.equal(parseReminderDelay("30s"), 30_000);
  assert.equal(parseReminderDelay("10m"), 600_000);
  assert.equal(parseReminderDelay("2h"), 7_200_000);
  assert.equal(parseReminderDelay("1d"), 86_400_000);
  assert.equal(parseReminderDelay("5s"), MIN_REMINDER_DELAY_MS);
  assert.equal(parseReminderDelay("7d"), MAX_REMINDER_DELAY_MS);

  for (const value of ["", "10", "10w", "-5m", "5 s", "1.5h", "1m30s", " 5m", "5m "]) {
    assert.throws(() => parseReminderDelay(value), /Use a relative time/);
  }
  assert.throws(() => parseReminderDelay("4s"), /minimum reminder time is 5 seconds/i);
  assert.throws(() => parseReminderDelay("8d"), /maximum reminder time is 7 days/i);
  assert.throws(() => parseReminderDelay("999999999999999999999d"), /outside the supported range/i);
});

test("duration formatting returns compact day/hour/minute/second values", () => {
  assert.equal(formatReminderDuration(0), "less than 1s");
  assert.equal(formatReminderDuration(5_000), "5s");
  assert.equal(formatReminderDuration(90_000), "1m 30s");
  assert.equal(formatReminderDuration(3_661_000), "1h 1m 1s");
  assert.equal(formatReminderDuration(90_061_000), "1d 1h 1m 1s");
  assert.throws(() => formatReminderDuration(-1), /non-negative/);
});

test("JSON reminder store persists privately and recovers after a new store instance", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "mushii-reminders-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const filePath = join(root, "private", "reminders.json");
  const store = new JsonReminderStore({ filePath });
  const reminder = makeRecord();

  await store.create(reminder);

  const fileMetadata = await stat(filePath);
  const directoryMetadata = await stat(join(root, "private"));
  assert.equal(fileMetadata.mode & 0o777, 0o600);
  assert.equal(directoryMetadata.mode & 0o777, 0o700);

  const recoveredStore = new JsonReminderStore({ filePath });
  assert.deepEqual(await recoveredStore.listAll(), [reminder]);
  assert.deepEqual(await recoveredStore.listForOwner(OWNER_B), []);
});

test("JSON reminder store enforces per-owner limits and protects ownership on delete", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "mushii-reminders-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = new JsonReminderStore({
    filePath: join(root, "private", "reminders.json"),
    maxPerOwner: 1
  });
  const first = makeRecord();
  await store.create(first);

  await assert.rejects(
    store.create(makeRecord({ id: randomUUID() })),
    /active reminder limit/i
  );
  assert.equal(await store.delete(first.id, OWNER_B), false);
  assert.deepEqual(await store.listForOwner(OWNER_A), [first]);
  assert.equal(await store.delete(first.id, OWNER_A), true);
  assert.deepEqual(await store.listAll(), []);
});

test("corrupt reminder storage fails closed without replacing the original data", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "mushii-reminders-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const filePath = join(root, "private", "reminders.json");
  const store = new JsonReminderStore({ filePath });
  await store.create(makeRecord());
  const original = await readFile(filePath, "utf8");
  await writeFile(filePath, "{broken json", { mode: 0o600 });

  const brokenStore = new JsonReminderStore({ filePath });
  await assert.rejects(brokenStore.listAll(), /unreadable or malformed/i);
  assert.equal(await readFile(filePath, "utf8"), "{broken json");
  assert.notEqual(original, "{broken json");
});

test("reminder service validates direct private addresses, content and delay limits", async () => {
  const { service } = createService();

  await assert.rejects(service.create({
    ownerJid: "123@g.us",
    chatJid: "123@g.us",
    text: "Group reminder",
    delayMs: 10_000
  }), /direct private-chat JID/);

  await assert.rejects(service.create({
    ownerJid: OWNER_A,
    chatJid: "status@broadcast",
    text: "Status reminder",
    delayMs: 10_000
  }), /direct private-chat JID/);

  await assert.rejects(service.create({
    ownerJid: OWNER_A,
    chatJid: OWNER_A,
    text: " ",
    delayMs: 10_000
  }), /1 to 500 characters/);

  await assert.rejects(service.create({
    ownerJid: OWNER_A,
    chatJid: OWNER_A,
    text: "Too soon",
    delayMs: 1_000
  }), /between 5 seconds and 7 days/i);

  await assert.rejects(service.create({
    ownerJid: OWNER_A,
    chatJid: OWNER_A,
    text: "Too long",
    delayMs: MAX_REMINDER_DELAY_MS + 1
  }), /between 5 seconds and 7 days/i);
});

test("reminder scheduler restores pending records and emits a normalized due event", async () => {
  const { service, store, eventBus, timers } = createService();
  const created = await service.create({
    ownerJid: OWNER_A,
    chatJid: OWNER_A,
    text: "Call home",
    delayMs: 5_000
  });

  const delivered = [];
  eventBus.on(REMINDER_DUE_EVENT, (event) => delivered.push(event));
  await service.start();
  await service.start();
  assert.equal(timers.pendingCount, 1);

  await timers.advance(4_999);
  assert.equal(delivered.length, 0);
  await timers.advance(1);

  assert.equal(delivered.length, 1);
  assert.deepEqual(delivered[0], {
    id: created.id,
    ownerJid: OWNER_A,
    chatJid: OWNER_A,
    text: "Call home",
    createdAt: 1_000_000,
    dueAt: 1_005_000
  });
  assert.deepEqual(await store.listAll(), []);
  assert.equal(timers.pendingCount, 0);
});

test("scheduler preserves due reminders when no delivery listener exists and retries later", async () => {
  const { service, store, eventBus, timers } = createService();
  const created = await service.create({
    ownerJid: OWNER_A,
    chatJid: OWNER_A,
    text: "Retry delivery",
    delayMs: 5_000
  });

  await service.start();
  await timers.advance(5_000);
  assert.equal((await store.listAll()).length, 1);
  assert.equal(timers.pendingCount, 1);

  const delivered = [];
  eventBus.on(REMINDER_DUE_EVENT, (event) => delivered.push(event.id));
  await timers.advance(60_000);

  assert.deepEqual(delivered, [created.id]);
  assert.deepEqual(await store.listAll(), []);
});

test("scheduler retries failed deliveries and removes the reminder only after success", async () => {
  const { service, store, eventBus, timers } = createService();
  const created = await service.create({
    ownerJid: OWNER_A,
    chatJid: OWNER_A,
    text: "Temporary failure",
    delayMs: 5_000
  });
  let attempts = 0;
  eventBus.on(REMINDER_DUE_EVENT, () => {
    attempts += 1;
    if (attempts === 1) throw new Error("temporary transport failure");
  });

  await service.start();
  await timers.advance(5_000);
  assert.equal(attempts, 1);
  assert.equal((await store.listAll()).length, 1);

  await timers.advance(60_000);
  assert.equal(attempts, 2);
  assert.deepEqual(await store.listAll(), []);
  assert.equal(created.id.length, 36);
});

test("stopping the scheduler clears timers but keeps pending reminders for restart", async () => {
  const { service, store, eventBus, timers } = createService();
  const created = await service.create({
    ownerJid: OWNER_A,
    chatJid: OWNER_A,
    text: "Survive stop",
    delayMs: 5_000
  });
  await service.start();
  await service.stop();
  assert.equal(timers.pendingCount, 0);

  await timers.advance(10_000);
  assert.equal((await store.listAll()).length, 1);

  const delivered = [];
  eventBus.on(REMINDER_DUE_EVENT, (event) => delivered.push(event.id));
  await service.start();
  await timers.advance(0);
  assert.deepEqual(delivered, [created.id]);
  assert.deepEqual(await store.listAll(), []);
});

test("reminder cancellation is scoped to the owner and rejects ambiguous prefixes", async () => {
  const { service, store } = createService();
  const first = makeRecord({ id: "aaaaaaaa-1111-4111-8111-111111111111" });
  const second = makeRecord({ id: "aaaaaaaa-2222-4222-8222-222222222222" });
  const third = makeRecord({ id: "bbbbbbbb-3333-4333-8333-333333333333", ownerJid: OWNER_B, chatJid: OWNER_B });
  await store.create(first);
  await store.create(second);
  await store.create(third);

  assert.deepEqual(await service.cancel(OWNER_A, "aaaaaaaa"), { status: "ambiguous" });
  assert.deepEqual(await service.cancel(OWNER_B, "aaaaaaaa"), { status: "not-found" });
  assert.deepEqual(await service.cancel(OWNER_A, "bbbbbbbb"), { status: "not-found" });
  assert.deepEqual(await service.cancel(OWNER_A, "aaaaaaaa1"), { status: "cancelled", id: first.id });
  assert.equal((await store.listForOwner(OWNER_A)).length, 1);
  assert.equal((await store.listForOwner(OWNER_B)).length, 1);
});

test("reminder commands provide legacy-compatible aliases and operate only on the sender's reminders", async () => {
  const { service } = createService();
  const registry = new CommandRegistry();
  createReminderCommands(registry, {
    service,
    prefix: ".",
    timezone: "Africa/Kigali",
    clock: () => 1_000_000
  });

  assert.equal(registry.resolve("remindme").name, "remind");
  assert.equal(registry.resolve("reminder").name, "remind");
  assert.equal(registry.resolve("reminders").name, "myreminders");
  assert.equal(registry.resolve("listreminders").name, "myreminders");
  assert.equal(registry.resolve("stopreminder").name, "stopremind");

  const engine = new PrivateChatCommandEngine({
    eventBus: new EventBus(),
    registry
  });
  const commandContext = {
    kind: "private",
    chatJid: OWNER_A,
    senderJid: OWNER_A
  };

  const created = await engine.handle({
    ...commandContext,
    text: ".remind 10m Call home"
  });
  assert.equal(created.status, "executed");
  assert.equal(created.result.status, "scheduled");
  assert.match(created.result.text, /Reminder saved/);

  const listed = await engine.handle({
    ...commandContext,
    text: ".myreminders"
  });
  assert.equal(listed.result.reminders.length, 1);
  assert.match(listed.result.text, /Call home/);

  const otherSender = await engine.handle({
    kind: "private",
    chatJid: OWNER_B,
    senderJid: OWNER_B,
    text: ".stopremind " + created.result.reminderId
  });
  assert.equal(otherSender.result.error, "not-found");

  const cancelled = await engine.handle({
    ...commandContext,
    text: ".stopremind " + created.result.reminderId
  });
  assert.equal(cancelled.result.status, "cancelled");

  const empty = await engine.handle({
    ...commandContext,
    text: ".reminders"
  });
  assert.equal(empty.result.status, "empty");
});

test("reminder commands return usage and invalid-time guidance", async () => {
  const { service } = createService();
  const registry = new CommandRegistry();
  createReminderCommands(registry, { service });
  const context = { senderJid: OWNER_A, chatJid: OWNER_A };

  const usage = await registry.resolve("remind").execute({ ...context, args: [] });
  const invalid = await registry.resolve("remind").execute({
    ...context,
    args: ["2m", "Do something"]
  });
  const cancelUsage = await registry.resolve("stopremind").execute({
    ...context,
    args: []
  });

  assert.equal(usage.error, "usage");
  assert.equal(invalid.error, "invalid-time");
  assert.match(invalid.text, /minimum reminder time is 5 seconds/i);
  assert.equal(cancelUsage.error, "usage");
});
