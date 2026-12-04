import test from "node:test";
import assert from "node:assert/strict";
import { evaluateMathExpression } from "../src/features/private-chat/safe-calculator.js";
import { CommandRegistry, createHelpCommand, createMenuCommand } from "../src/features/private-chat/command-registry.js";
import { createReferenceCommands, formatUptime } from "../src/features/private-chat/default-commands.js";
import { EventBus } from "../src/core/event-bus.js";
import { PrivateChatCommandEngine, PRIVATE_MESSAGE_EVENT } from "../src/features/private-chat/command-engine.js";

test("safe calculator handles precedence, parentheses, powers and unary signs", () => {
  assert.equal(evaluateMathExpression("25 * 4"), 100);
  assert.equal(evaluateMathExpression("(100 + 50) / 3"), 50);
  assert.equal(evaluateMathExpression("2 ** 3 ** 2"), 512);
  assert.equal(evaluateMathExpression("-2^2"), -4);
  assert.equal(evaluateMathExpression("2^-2"), 0.25);
  assert.equal(evaluateMathExpression("17 % 5"), 2);
});

test("safe calculator rejects code, invalid expressions and non-finite results", () => {
  assert.throws(() => evaluateMathExpression("process.exit()"), /unsupported character/);
  assert.throws(() => evaluateMathExpression("2 + (3 * 4"), /closing parenthesis/);
  assert.throws(() => evaluateMathExpression("5 / 0"), /Division by zero/);
  assert.throws(() => evaluateMathExpression("2 ** 10000"), /not finite/);
  assert.throws(() => evaluateMathExpression(""), /number/);
  assert.throws(() => evaluateMathExpression("1".repeat(129)), /too long/);
});

test("uptime formatter returns compact day/hour/minute/second text", () => {
  assert.equal(formatUptime(0), "0s");
  assert.equal(formatUptime(65), "1m 5s");
  assert.equal(formatUptime(3661), "1h 1m 1s");
  assert.equal(formatUptime(90061), "1d 1h 1m 1s");
});

test("reference command pack registers MUSHII/Silva starter command names and aliases", async () => {
  const registry = new CommandRegistry();
  createReferenceCommands(registry, {
    random: () => 0,
    uptimeSeconds: () => 65
  });

  assert.equal(registry.resolve("ping").name, "ping");
  assert.equal(registry.resolve("runtime").name, "uptime");
  assert.equal(registry.resolve("calculate").name, "calc");
  assert.equal(registry.resolve("magic8").name, "8ball");
  assert.equal(registry.resolve("jokes").name, "joke");
  assert.equal(registry.resolve("commands").name, "menu");

  assert.deepEqual(await registry.resolve("ping").execute({}), {
    text: "🏓 MUSHII CORE command layer is responding.",
    status: "ready"
  });
  assert.equal((await registry.resolve("runtime").execute({})).text, "⏳ MUSHII CORE uptime: 1m 5s");
  assert.deepEqual(await registry.resolve("calc").execute({ rawArgs: "25 * 4" }), {
    text: "🧮 25 * 4 = 100",
    expression: "25 * 4",
    result: 100
  });
  assert.equal((await registry.resolve("magic8").execute({ rawArgs: "Will I finish?" })).answer, "It is certain.");
  assert.equal((await registry.resolve("jokes").execute({})).joke, "Why did the computer get cold? It left its Windows open.");
});

test("menu and help commands use only registered commands and categories", () => {
  const registry = new CommandRegistry();
  registry.register({
    name: "ping",
    aliases: ["p"],
    category: "Bot Info",
    description: "Check the command layer",
    usage: ".ping",
    execute: () => null
  });
  registry.register({
    name: "calc",
    aliases: ["math"],
    category: "Utilities",
    description: "Calculate safely",
    usage: ".calc <expression>",
    execute: () => null
  });
  registry.register({
    name: "restart",
    category: "Bot Info",
    access: "owner",
    execute: () => null
  });

  const help = createHelpCommand(registry);
  const menu = createMenuCommand(registry);

  const publicMenu = menu.execute({ isOwner: false });
  assert.equal(publicMenu.totalCommands, 2);
  assert.deepEqual(publicMenu.categories, [
    { id: 1, name: "Bot Info", count: 1 },
    { id: 2, name: "Utilities", count: 1 }
  ]);

  assert.deepEqual(menu.execute({ args: ["2"], isOwner: false }).commands.map((c) => c.name), ["calc"]);
  assert.equal(menu.execute({ args: ["Missing"] }).notFound, "Missing");
  assert.equal(help.execute({ args: ["math"] }).command.name, "calc");
  assert.equal(help.execute({ args: ["restart"], isOwner: false }).forbidden, "restart");
  assert.equal(help.execute({ args: ["restart"], isOwner: true }).command.name, "restart");
  assert.equal(help.execute({ isOwner: false }).commands.some((c) => c.name === "restart"), false);
});

test("help aliases resolve and registry suggests likely command names", () => {
  const registry = new CommandRegistry();
  registry.register({ name: "ping", aliases: ["p"], execute: () => null });
  registry.register({ name: "uptime", execute: () => null });

  assert.equal(registry.resolve("H"), null);
  assert.deepEqual(registry.suggest("pign"), ["ping"]);
  assert.deepEqual(registry.suggest("upitme"), ["uptime"]);
});

test("engine supports both .help command and command help syntax", async () => {
  const eventBus = new EventBus();
  const registry = new CommandRegistry();
  createReferenceCommands(registry, { random: () => 0, uptimeSeconds: () => 1 });
  const engine = new PrivateChatCommandEngine({ eventBus, registry });

  const helpCommand = await engine.handle({
    kind: "private",
    chatJid: "250788123456@s.whatsapp.net",
    senderJid: "250788123456@s.whatsapp.net",
    text: ".help runtime"
  });
  const suffixHelp = await engine.handle({
    kind: "private",
    chatJid: "250788123456@s.whatsapp.net",
    senderJid: "250788123456@s.whatsapp.net",
    text: ".runtime help"
  });

  assert.equal(helpCommand.status, "executed");
  assert.equal(helpCommand.result.command.name, "uptime");
  assert.equal(suffixHelp.status, "help");
  assert.equal(suffixHelp.command, "uptime");
  assert.equal(suffixHelp.result.usage, ".uptime");
});

test("engine returns useful suggestions for unknown commands", async () => {
  const registry = new CommandRegistry();
  createReferenceCommands(registry);
  const engine = new PrivateChatCommandEngine({ eventBus: new EventBus(), registry });
  const result = await engine.handle({
    kind: "private",
    chatJid: "250788123456@s.whatsapp.net",
    senderJid: "250788123456@s.whatsapp.net",
    text: ".pign"
  });

  assert.deepEqual(result, {
    status: "unknown-command",
    command: "pign",
    suggestions: ["ping"]
  });
});

test("engine does not reveal owner-only command help to unauthorized senders", async () => {
  const registry = new CommandRegistry();
  registry.register({
    name: "restart",
    access: "owner",
    usage: ".restart",
    execute: () => "restarting"
  });
  const engine = new PrivateChatCommandEngine({
    eventBus: new EventBus(),
    registry,
    isOwner: () => false
  });
  const result = await engine.handle({
    kind: "private",
    chatJid: "250788123456@s.whatsapp.net",
    senderJid: "250788123456@s.whatsapp.net",
    text: ".restart help"
  });

  assert.deepEqual(result, { status: "forbidden", command: "restart" });
});

test("event bus subscription and private-only filter remain active with default commands", async () => {
  const eventBus = new EventBus();
  const registry = new CommandRegistry();
  createReferenceCommands(registry, { random: () => 0 });
  const outcomes = [];
  const engine = new PrivateChatCommandEngine({ eventBus, registry });
  eventBus.on("command.outcome", (value) => outcomes.push(value));
  engine.start();
  await eventBus.emit(PRIVATE_MESSAGE_EVENT, {
    kind: "status",
    chatJid: "status@broadcast",
    senderJid: "250788123456@s.whatsapp.net",
    text: ".ping"
  });
  await eventBus.emit(PRIVATE_MESSAGE_EVENT, {
    kind: "private",
    chatJid: "250788123456@s.whatsapp.net",
    senderJid: "250788123456@s.whatsapp.net",
    text: ".ping"
  });
  engine.stop();

  assert.equal(outcomes.length, 0);
  assert.equal(eventBus.listenerCount(PRIVATE_MESSAGE_EVENT), 0);
});
