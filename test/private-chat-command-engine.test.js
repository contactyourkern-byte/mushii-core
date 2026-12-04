import test from "node:test";
import assert from "node:assert/strict";
import { EventBus } from "../src/core/event-bus.js";
import { parseCommand } from "../src/features/private-chat/command-parser.js";
import {
  CommandRegistry,
  createHelpCommand
} from "../src/features/private-chat/command-registry.js";
import {
  PrivateChatCommandEngine,
  PRIVATE_MESSAGE_EVENT
} from "../src/features/private-chat/command-engine.js";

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

function makeEngine({ isOwner = () => false } = {}) {
  const eventBus = new EventBus();
  const registry = new CommandRegistry();
  const engine = new PrivateChatCommandEngine({ eventBus, registry, isOwner });
  return { eventBus, registry, engine };
}

test("parses command names, normalizes case and preserves quoted arguments", () => {
  assert.deepEqual(parseCommand('.PiNg "hello world" \'two words\' plain\\ value'), {
    valid: true,
    name: "ping",
    args: ["hello world", "two words", "plain value"],
    rawArgs: '"hello world" \'two words\' plain\\ value'
  });
});

test("supports a configurable prefix and empty arguments", () => {
  assert.deepEqual(parseCommand("!remind", { prefix: "!" }), {
    valid: true,
    name: "remind",
    args: [],
    rawArgs: ""
  });
});

test("returns null for normal text and a structured error for malformed commands", () => {
  assert.equal(parseCommand("hello there"), null);
  assert.equal(parseCommand("  normal text"), null);
  assert.deepEqual(parseCommand("."), {
    valid: false,
    reason: "empty-command"
  });
  assert.deepEqual(parseCommand('.say "unfinished'), {
    valid: false,
    reason: "unclosed-quote"
  });
});

test("rejects unsafe command prefix configuration", () => {
  assert.throws(() => parseCommand(".ping", { prefix: "" }), /prefix/);
  assert.throws(() => parseCommand(".ping", { prefix: "bad prefix" }), /prefix/);
});

test("registry resolves aliases and rejects duplicate or invalid names", () => {
  const registry = new CommandRegistry();
  const ping = registry.register({
    name: "ping",
    aliases: ["p"],
    description: "Check availability",
    execute: async () => "pong"
  });

  assert.equal(registry.resolve("ping"), ping);
  assert.equal(registry.resolve("P"), ping);
  assert.equal(registry.size, 1);

  assert.throws(() => registry.register({
    name: "other",
    aliases: ["p"],
    execute: () => null
  }), /already registered/);

  assert.throws(() => registry.register({
    name: "bad name",
    execute: () => null
  }), /valid command name/);
});

test("registry validates handlers and access level", () => {
  const registry = new CommandRegistry();
  assert.throws(() => registry.register({ name: "missing-handler" }), /execute/);
  assert.throws(() => registry.register({
    name: "invalid-access",
    access: "admin",
    execute: () => null
  }), /access/);
});

test("help command lists public commands and hides owner commands from normal users", async () => {
  const registry = new CommandRegistry();
  registry.register({ name: "ping", description: "Ping", execute: () => "pong" });
  registry.register({ name: "restart", access: "owner", execute: () => "restarting" });
  const help = registry.register(createHelpCommand(registry));

  const publicHelp = await help.execute({ isOwner: false });
  const ownerHelp = await help.execute({ isOwner: true });

  assert.deepEqual(publicHelp.commands.map((item) => item.name), ["ping", "help"]);
  assert.deepEqual(ownerHelp.commands.map((item) => item.name), ["ping", "restart", "help"]);
});

test("engine ignores normal text and non-private, Status and outgoing events", async () => {
  const { eventBus, registry, engine } = makeEngine();
  let calls = 0;
  registry.register({ name: "ping", execute: () => { calls += 1; } });
  engine.start();

  const outcomes = await Promise.all([
    eventBus.emit(PRIVATE_MESSAGE_EVENT, privateMessage({ text: "hello" })),
    eventBus.emit(PRIVATE_MESSAGE_EVENT, privateMessage({ kind: "status" })),
    eventBus.emit(PRIVATE_MESSAGE_EVENT, privateMessage({ kind: "group" })),
    eventBus.emit(PRIVATE_MESSAGE_EVENT, privateMessage({ fromMe: true })),
    eventBus.emit(PRIVATE_MESSAGE_EVENT, privateMessage({ direction: "outgoing" }))
  ]);

  assert.equal(calls, 0);
  assert.equal(outcomes.length, 5);
  engine.stop();
});

test("engine dispatches private commands and resolves aliases", async () => {
  const { eventBus, registry, engine } = makeEngine();
  const received = [];
  registry.register({
    name: "ping",
    aliases: ["p"],
    execute: async (context) => {
      received.push(context);
      return "pong";
    }
  });
  engine.start();

  await eventBus.emit(PRIVATE_MESSAGE_EVENT, privateMessage({ text: '.P "two words" more' }));

  assert.equal(received.length, 1);
  assert.equal(received[0].command, "ping");
  assert.equal(received[0].alias, "p");
  assert.deepEqual(received[0].args, ["two words", "more"]);
  assert.equal(received[0].senderJid, "250788123456@s.whatsapp.net");
  engine.stop();
});

test("owner-only commands reject unauthorized senders and allow an authorized owner", async () => {
  const { eventBus, registry, engine } = makeEngine({
    isOwner: (jid) => jid === "owner@lid"
  });
  const senders = [];
  registry.register({
    name: "restart",
    access: "owner",
    execute: async ({ senderJid }) => {
      senders.push(senderJid);
      return "accepted";
    }
  });
  engine.start();

  const unauthorized = await engine.handle(privateMessage({ text: ".restart" }));
  const authorized = await engine.handle(privateMessage({
    text: ".restart",
    senderJid: "owner@lid"
  }));

  assert.deepEqual(unauthorized, {
    status: "forbidden",
    command: "restart"
  });
  assert.deepEqual(authorized, {
    status: "executed",
    command: "restart",
    result: "accepted"
  });
  assert.deepEqual(senders, ["owner@lid"]);
  engine.stop();
});

test("engine returns structured outcomes for unknown, malformed and failing commands", async () => {
  const { registry, engine } = makeEngine();
  registry.register({
    name: "explode",
    execute: async () => { throw new Error("sensitive error must not escape"); }
  });

  assert.deepEqual(await engine.handle(privateMessage({ text: ".missing" })), {
    status: "unknown-command",
    command: "missing"
  });
  assert.deepEqual(await engine.handle(privateMessage({ text: '.say "broken' })), {
    status: "failed",
    reason: "unclosed-quote"
  });
  assert.deepEqual(await engine.handle(privateMessage({ text: ".explode" })), {
    status: "failed",
    command: "explode",
    reason: "handler-failed"
  });
});

test("engine start and stop manage one event subscription", async () => {
  const { eventBus, registry, engine } = makeEngine();
  let calls = 0;
  registry.register({ name: "ping", execute: () => { calls += 1; } });

  engine.start();
  engine.start();
  assert.equal(eventBus.listenerCount(PRIVATE_MESSAGE_EVENT), 1);

  await eventBus.emit(PRIVATE_MESSAGE_EVENT, privateMessage());
  assert.equal(calls, 1);

  engine.stop();
  engine.stop();
  assert.equal(eventBus.listenerCount(PRIVATE_MESSAGE_EVENT), 0);

  await eventBus.emit(PRIVATE_MESSAGE_EVENT, privateMessage());
  assert.equal(calls, 1);
});
