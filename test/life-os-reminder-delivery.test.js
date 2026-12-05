import test from "node:test";
import assert from "node:assert/strict";
import { EventBus } from "../src/core/event-bus.js";
import {
  REMINDER_DUE_EVENT,
  ReminderDelivery
} from "../src/features/life-os/reminder-delivery.js";

const OWNER = "250788123456@s.whatsapp.net";

function reminder(overrides = {}) {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    ownerJid: OWNER,
    chatJid: OWNER,
    text: "Drink water",
    createdAt: 1_700_000_000_000,
    dueAt: 1_700_000_300_000,
    ...overrides
  };
}

function createHarness({ sendText, maxMessageLength = 4096, dedupeLimit = 2000 } = {}) {
  const eventBus = new EventBus();
  const sent = [];
  const sender = sendText ?? (async (jid, text) => { sent.push({ jid, text }); });
  const delivery = new ReminderDelivery({
    eventBus,
    sendText: sender,
    maxMessageLength,
    dedupeLimit
  });
  return { eventBus, delivery, sent };
}

test("due reminder events are delivered to the stored private chat", async () => {
  const { eventBus, delivery, sent } = createHarness();
  delivery.start();

  const handlers = await eventBus.emit(REMINDER_DUE_EVENT, reminder());

  assert.equal(handlers, 1);
  assert.deepEqual(sent, [{
    jid: OWNER,
    text: "⏰ 🌱 MUSHII\n\nDrink water\n\nIgihe kirageze."
  }]);
  delivery.stop();
});

test("delivery refuses group, Status, broadcast and newsletter destinations", async () => {
  const { delivery, sent } = createHarness();
  const invalidDestinations = [
    "123456789@g.us",
    "status@broadcast",
    "123456@broadcast",
    "123456@newsletter"
  ];

  for (const chatJid of invalidDestinations) {
    await assert.rejects(
      delivery.handle(reminder({ chatJid })),
      /direct private-chat destination/
    );
  }
  await assert.rejects(
    delivery.handle(reminder({ ownerJid: "123456@g.us" })),
    /direct private-chat destination/
  );
  assert.equal(sent.length, 0);
});

test("invalid reminder data fails closed before contacting the sender", async () => {
  const { delivery, sent } = createHarness();
  await assert.rejects(delivery.handle(reminder({ text: " " })), /1 to 500 characters/);
  await assert.rejects(delivery.handle(reminder({ dueAt: 1 })), /timestamps are invalid/);
  await assert.rejects(delivery.handle(reminder({ id: "not-a-uuid" })), /id is invalid/);
  assert.equal(sent.length, 0);
});

test("delivery errors propagate generically so the reminder scheduler can retry", async () => {
  let attempts = 0;
  const sent = [];
  const { eventBus, delivery } = createHarness({
    sendText: async (jid, text) => {
      attempts += 1;
      if (attempts === 1) throw new Error("secret auth state must not escape");
      sent.push({ jid, text });
    }
  });
  delivery.start();

  await assert.rejects(
    eventBus.emit(REMINDER_DUE_EVENT, reminder()),
    (error) => {
      assert.ok(error instanceof AggregateError);
      assert.match(error.message, /handlers failed/);
      assert.doesNotMatch(error.message, /secret auth state/);
      return true;
    }
  );
  assert.equal(attempts, 1);
  assert.equal(sent.length, 0);

  await eventBus.emit(REMINDER_DUE_EVENT, reminder());
  assert.equal(attempts, 2);
  assert.equal(sent.length, 1);
  delivery.stop();
});

test("successful delivery is deduplicated but failed delivery remains retryable", async () => {
  let attempts = 0;
  const sent = [];
  const { delivery } = createHarness({
    sendText: async (jid, text) => {
      attempts += 1;
      if (attempts === 1) throw new Error("temporary failure");
      sent.push({ jid, text });
    }
  });

  await assert.rejects(delivery.handle(reminder()), /Reminder delivery failed/);
  assert.deepEqual(await delivery.handle(reminder()), {
    status: "delivered",
    reminderId: reminder().id
  });
  assert.deepEqual(await delivery.handle(reminder()), {
    status: "duplicate",
    reminderId: reminder().id
  });
  assert.equal(attempts, 2);
  assert.equal(sent.length, 1);
});

test("concurrent duplicate due events do not send the same reminder twice", async () => {
  let finishSend;
  const sent = [];
  const { delivery } = createHarness({
    sendText: async (jid, text) => {
      sent.push({ jid, text });
      await new Promise((resolve) => { finishSend = resolve; });
    }
  });

  const first = delivery.handle(reminder());
  const duplicate = await delivery.handle(reminder());
  assert.deepEqual(duplicate, {
    status: "in-flight",
    reminderId: reminder().id
  });
  assert.equal(sent.length, 1);
  finishSend();
  assert.deepEqual(await first, {
    status: "delivered",
    reminderId: reminder().id
  });
});

test("reminder messages respect the configured Unicode character limit", async () => {
  const { delivery, sent } = createHarness({ maxMessageLength: 24 });
  await delivery.handle(reminder({ text: "🌱".repeat(100) }));
  assert.equal(Array.from(sent[0].text).length, 24);
  assert.ok(sent[0].text.endsWith("…"));
});

test("completed reminder IDs are kept in a bounded cache", async () => {
  const { delivery, sent } = createHarness({ dedupeLimit: 1 });
  const first = reminder();
  const second = reminder({
    id: "00000000-0000-4000-8000-000000000002",
    text: "Call home"
  });

  await delivery.handle(first);
  await delivery.handle(second);
  await delivery.handle(first);
  assert.equal(sent.length, 3);
});

test("start and stop are idempotent and manage one reminder event listener", async () => {
  const { eventBus, delivery, sent } = createHarness();
  delivery.start();
  delivery.start();
  assert.equal(eventBus.listenerCount(REMINDER_DUE_EVENT), 1);

  await eventBus.emit(REMINDER_DUE_EVENT, reminder());
  delivery.stop();
  delivery.stop();
  assert.equal(eventBus.listenerCount(REMINDER_DUE_EVENT), 0);

  await eventBus.emit(REMINDER_DUE_EVENT, reminder({
    id: "00000000-0000-4000-8000-000000000003"
  }));
  assert.equal(sent.length, 1);
});
