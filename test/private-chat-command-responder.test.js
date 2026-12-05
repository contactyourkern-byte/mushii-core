import test from "node:test";
import assert from "node:assert/strict";
import { EventBus } from "../src/core/event-bus.js";
import { CommandRegistry } from "../src/features/private-chat/command-registry.js";
import { PrivateChatCommandEngine, PRIVATE_MESSAGE_EVENT } from "../src/features/private-chat/command-engine.js";
import {
  PrivateCommandResponder,
  formatPrivateCommandReply
} from "../src/features/private-chat/command-responder.js";

function privateMessage(overrides = {}) {
  return {
    kind: "private",
    chatJid: "250788123456@s.whatsapp.net",
    senderJid: "250788123456@s.whatsapp.net",
    messageId: "message-1",
    text: ".ping",
    ...overrides
  };
}

function createHarness({ maxReplyLength = 4096, dedupeLimit = 2000, isOwner = () => false } = {}) {
  const eventBus = new EventBus();
  const registry = new CommandRegistry();
  const commandEngine = new PrivateChatCommandEngine({ eventBus, registry, isOwner });
  const sent = [];
  const responder = new PrivateCommandResponder({
    eventBus,
    commandEngine,
    sendText: async (jid, text) => { sent.push({ jid, text }); },
    maxReplyLength,
    dedupeLimit
  });
  return { eventBus, registry, commandEngine, responder, sent };
}

test("private command events execute once and send the command result to the private chat", async () => {
  const { eventBus, registry, responder, sent } = createHarness();
  registry.register({ name: "ping", execute: () => ({ text: "🏓 MUSHII is ready." }) });
  responder.start();

  await eventBus.emit(PRIVATE_MESSAGE_EVENT, privateMessage());

  assert.deepEqual(sent, [{
    jid: "250788123456@s.whatsapp.net",
    text: "🏓 MUSHII is ready."
  }]);
  responder.stop();
});

test("responder rejects groups, Status, outgoing messages and invalid JIDs before command execution", async () => {
  const { eventBus, registry, responder, sent } = createHarness();
  let executions = 0;
  registry.register({ name: "ping", execute: () => { executions += 1; return "pong"; } });
  responder.start();

  const events = [
    privateMessage({ kind: "group", chatJid: "123456789@g.us" }),
    privateMessage({ kind: "status", chatJid: "status@broadcast" }),
    privateMessage({ fromMe: true }),
    privateMessage({ direction: "outgoing" }),
    privateMessage({ chatJid: "123456789@g.us" }),
    privateMessage({ senderJid: "123456789@newsletter" })
  ];
  for (const event of events) await eventBus.emit(PRIVATE_MESSAGE_EVENT, event);

  assert.equal(executions, 0);
  assert.equal(sent.length, 0);
  responder.stop();
});

test("unknown, forbidden and malformed commands receive safe guidance", async () => {
  const { registry, responder, sent } = createHarness();
  registry.register({ name: "ping", execute: () => "pong" });
  registry.register({ name: "restart", access: "owner", execute: () => "restarting" });

  await responder.handle(privateMessage({ text: ".pign", messageId: "unknown-1" }));
  await responder.handle(privateMessage({ text: ".restart", messageId: "forbidden-1" }));
  await responder.handle(privateMessage({ text: '.ping "broken', messageId: "malformed-1" }));

  assert.match(sent[0].text, /do not recognize \.pign/i);
  assert.match(sent[0].text, /\.ping/);
  assert.match(sent[1].text, /do not have permission/i);
  assert.match(sent[2].text, /could not read that command/i);
});

test("handler failures return a generic reply without exposing internal errors", async () => {
  const { registry, responder, sent } = createHarness();
  registry.register({
    name: "broken",
    execute: () => { throw new Error("private token must not be returned"); }
  });

  const result = await responder.handle(privateMessage({ text: ".broken" }));

  assert.equal(result.status, "replied");
  assert.match(sent[0].text, /could not be completed/i);
  assert.doesNotMatch(sent[0].text, /private token/);
});

test("help and menu result objects are rendered as readable text", () => {
  assert.match(formatPrivateCommandReply({
    status: "executed",
    result: {
      prefix: ".",
      command: {
        name: "remind",
        aliases: ["reminder"],
        description: "Create a reminder",
        usage: ".remind 10m drink water"
      }
    }
  }), /Usage: \.remind 10m drink water/);

  const menu = formatPrivateCommandReply({
    status: "executed",
    result: {
      prefix: ".",
      totalCommands: 1,
      categories: [{ id: 1, name: "Life OS", count: 1 }],
      commands: [{ name: "remind", usage: ".remind", description: "Create a reminder" }]
    }
  });
  assert.match(menu, /MUSHII — Commands/);
  assert.match(menu, /Life OS \(1\)/);
  assert.match(menu, /\.remind — Create a reminder/);
});

test("duplicate message IDs execute and reply only once", async () => {
  const { registry, responder, sent } = createHarness();
  let executions = 0;
  registry.register({ name: "increment", execute: () => { executions += 1; return "done"; } });

  const event = privateMessage({ text: ".increment", messageId: "same-id" });
  const first = await responder.handle(event);
  const second = await responder.handle(event);

  assert.equal(first.status, "replied");
  assert.deepEqual(second, { status: "ignored", reason: "duplicate-message" });
  assert.equal(executions, 1);
  assert.equal(sent.length, 1);
});

test("in-flight duplicates are blocked and completed IDs are bounded", async () => {
  const { registry, responder, sent } = createHarness({ dedupeLimit: 1 });
  let finish;
  let executions = 0;
  registry.register({
    name: "slow",
    execute: () => {
      executions += 1;
      if (executions > 1) return "done";
      return new Promise((resolve) => { finish = () => resolve("done"); });
    }
  });

  const first = responder.handle(privateMessage({ text: ".slow", messageId: "slow-id" }));
  await Promise.resolve();
  const duplicate = await responder.handle(privateMessage({ text: ".slow", messageId: "slow-id" }));
  assert.deepEqual(duplicate, { status: "ignored", reason: "duplicate-message" });
  finish();
  await first;

  await responder.handle(privateMessage({ text: ".slow", messageId: "new-id" }));
  assert.equal(executions, 2);
  assert.equal(sent.length, 2);
});

test("reply size is bounded by Unicode characters", async () => {
  const { registry, responder, sent } = createHarness({ maxReplyLength: 18 });
  registry.register({ name: "long", execute: () => ({ text: "🌱".repeat(100) }) });

  await responder.handle(privateMessage({ text: ".long" }));

  assert.equal(Array.from(sent[0].text).length, 18);
  assert.ok(sent[0].text.endsWith("…"));
});

test("delivery failures are contained and reported without exposing transport errors", async () => {
  const eventBus = new EventBus();
  const registry = new CommandRegistry();
  const commandEngine = new PrivateChatCommandEngine({ eventBus, registry });
  registry.register({ name: "ping", execute: () => "pong" });
  const responder = new PrivateCommandResponder({
    eventBus,
    commandEngine,
    sendText: async () => { throw new Error("socket auth secret"); }
  });

  const result = await responder.handle(privateMessage());
  assert.deepEqual(result, { status: "delivery-failed", command: "ping" });
});

test("start and stop are idempotent and maintain one event subscription", async () => {
  const { eventBus, registry, responder, sent } = createHarness();
  registry.register({ name: "ping", execute: () => "pong" });

  responder.start();
  responder.start();
  assert.equal(eventBus.listenerCount(PRIVATE_MESSAGE_EVENT), 1);
  await eventBus.emit(PRIVATE_MESSAGE_EVENT, privateMessage());
  responder.stop();
  responder.stop();
  assert.equal(eventBus.listenerCount(PRIVATE_MESSAGE_EVENT), 0);
  await eventBus.emit(PRIVATE_MESSAGE_EVENT, privateMessage({ messageId: "message-2" }));
  assert.equal(sent.length, 1);
});
