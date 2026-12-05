import test from "node:test";
import assert from "node:assert/strict";
import { EventBus } from "../src/core/event-bus.js";
import { PRIVATE_MESSAGE_EVENT } from "../src/features/private-chat/command-engine.js";
import { createPrivateCommandRuntime } from "../src/features/private-chat/runtime.js";

function privateMessage(text, messageId) {
  return {
    kind: "private",
    chatJid: "250788123456@s.whatsapp.net",
    senderJid: "250788123456@s.whatsapp.net",
    messageId,
    text
  };
}

test("runtime composes starter, reminder and note commands in one registry and responder", async () => {
  const eventBus = new EventBus();
  const sent = [];
  const runtime = createPrivateCommandRuntime({
    eventBus,
    sendText: async (jid, text) => { sent.push({ jid, text }); },
    commandRegistrars: [
      (registry) => registry.register({
        name: "remind",
        aliases: ["reminder"],
        category: "Life OS",
        description: "Create a personal reminder",
        usage: ".remind <time> <message>",
        execute: ({ args }) => ({ text: "Reminder created: " + args.join(" ") })
      }),
      (registry) => registry.register({
        name: "addnote",
        category: "Life OS",
        description: "Save a private note",
        usage: ".addnote <title> | <content>",
        execute: ({ rawArgs }) => ({ text: "Note saved: " + rawArgs })
      })
    ]
  });

  assert.equal(runtime.registry.resolve("ping").name, "ping");
  assert.equal(runtime.registry.resolve("reminder").name, "remind");
  assert.equal(runtime.registry.resolve("addnote").name, "addnote");
  assert.equal(runtime.registry.resolve("menu").name, "menu");

  runtime.start();
  await eventBus.emit(PRIVATE_MESSAGE_EVENT, privateMessage(".menu Life OS", "menu-1"));
  await eventBus.emit(PRIVATE_MESSAGE_EVENT, privateMessage(".reminder 5m drink water", "remind-1"));
  await eventBus.emit(PRIVATE_MESSAGE_EVENT, privateMessage(".addnote shopping | rice and beans", "note-1"));
  await eventBus.emit(PRIVATE_MESSAGE_EVENT, privateMessage(".help addnote", "help-1"));

  assert.equal(sent.length, 4);
  assert.match(sent[0].text, /\.remind <time> <message>/);
  assert.match(sent[0].text, /\.addnote <title> \| <content>/);
  assert.equal(sent[1].text, "Reminder created: 5m drink water");
  assert.equal(sent[2].text, "Note saved: shopping | rice and beans");
  assert.match(sent[3].text, /Usage: \.addnote <title> \| <content>/);
  assert.ok(sent.every((item) => item.jid === "250788123456@s.whatsapp.net"));
  runtime.stop();
});

test("runtime start and stop are idempotent and starter commands reply through one listener", async () => {
  const eventBus = new EventBus();
  const sent = [];
  const runtime = createPrivateCommandRuntime({
    eventBus,
    sendText: async (jid, text) => { sent.push({ jid, text }); }
  });

  assert.equal(runtime.started, false);
  assert.equal(eventBus.listenerCount(PRIVATE_MESSAGE_EVENT), 0);
  assert.equal(runtime.start(), runtime);
  runtime.start();
  assert.equal(runtime.started, true);
  assert.equal(eventBus.listenerCount(PRIVATE_MESSAGE_EVENT), 1);

  await eventBus.emit(PRIVATE_MESSAGE_EVENT, privateMessage(".ping", "ping-1"));
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /MUSHII CORE command layer is responding/);

  assert.equal(runtime.stop(), runtime);
  runtime.stop();
  assert.equal(runtime.started, false);
  assert.equal(eventBus.listenerCount(PRIVATE_MESSAGE_EVENT), 0);
});

test("runtime requires synchronous registrar callbacks and rejects invalid registrars", () => {
  const options = {
    eventBus: new EventBus(),
    sendText: async () => {}
  };

  assert.throws(() => createPrivateCommandRuntime({
    ...options,
    commandRegistrars: "not-an-array"
  }), /commandRegistrars must be an array/);

  assert.throws(() => createPrivateCommandRuntime({
    ...options,
    commandRegistrars: [null]
  }), /registrar must be a function/);

  assert.throws(() => createPrivateCommandRuntime({
    ...options,
    commandRegistrars: [async () => {}]
  }), /must be synchronous/);
});
