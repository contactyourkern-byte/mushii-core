import { isPrivateWhatsAppJid } from "../../adapters/whatsapp/jids.js";
import { PRIVATE_MESSAGE_EVENT } from "./command-engine.js";

function isPrivateInboundEvent(event) {
  return Boolean(
    event &&
    event.kind === "private" &&
    event.fromMe !== true &&
    event.direction !== "outgoing" &&
    isPrivateWhatsAppJid(event.chatJid) &&
    isPrivateWhatsAppJid(event.senderJid) &&
    typeof event.text === "string"
  );
}

function formatCommandDefinition(command, prefix) {
  if (!command || typeof command.name !== "string") return null;
  const lines = [prefix + command.name];
  if (typeof command.description === "string" && command.description.trim()) {
    lines.push(command.description.trim());
  }
  const usage = typeof command.usage === "string" && command.usage.trim()
    ? command.usage.trim()
    : prefix + command.name;
  lines.push("Usage: " + usage);
  if (Array.isArray(command.aliases) && command.aliases.length > 0) {
    lines.push("Aliases: " + command.aliases.join(", "));
  }
  return lines.join("\n");
}

function formatCommandCollection(result, prefix) {
  const lines = ["🌱 MUSHII — " + (result.category || "Commands")];
  if (Number.isInteger(result.totalCommands)) {
    lines.push("Available commands: " + result.totalCommands);
  }
  if (Array.isArray(result.categories) && result.categories.length > 0) {
    lines.push("", "Categories:");
    for (const category of result.categories) {
      if (!category || typeof category.name !== "string") continue;
      const count = Number.isInteger(category.count) ? " (" + category.count + ")" : "";
      const number = Number.isInteger(category.id) ? category.id + ". " : "• ";
      lines.push(number + category.name + count);
    }
  }
  if (Array.isArray(result.commands) && result.commands.length > 0) {
    lines.push("", "Commands:");
    for (const command of result.commands) {
      if (!command || typeof command.name !== "string") continue;
      const usage = typeof command.usage === "string" && command.usage.trim()
        ? command.usage.trim()
        : prefix + command.name;
      const description = typeof command.description === "string" && command.description.trim()
        ? " — " + command.description.trim()
        : "";
      lines.push("• " + usage + description);
    }
  }
  return lines.length > 1 ? lines.join("\n") : null;
}

function formatCommandResult(result, prefix) {
  if (typeof result === "string") return result.trim() || null;
  if (!result || typeof result !== "object") return null;
  if (typeof result.text === "string" && result.text.trim()) return result.text.trim();
  if (result.notFound) {
    const suggestionText = Array.isArray(result.suggestions) && result.suggestions.length > 0
      ? "\nTry: " + result.suggestions.map((name) => prefix + name).join(", ")
      : "";
    return "I could not find that command." + suggestionText;
  }
  if (result.command && typeof result.command === "object") {
    return formatCommandDefinition(result.command, prefix);
  }
  if (Array.isArray(result.commands) || Array.isArray(result.categories)) {
    return formatCommandCollection(result, prefix);
  }
  return null;
}

export function formatPrivateCommandReply(outcome, { prefix = "." } = {}) {
  if (!outcome || typeof outcome !== "object") return null;
  if (outcome.status === "executed" || outcome.status === "help") {
    return formatCommandResult(outcome.result, prefix);
  }
  if (outcome.status === "unknown-command") {
    const suggestionText = Array.isArray(outcome.suggestions) && outcome.suggestions.length > 0
      ? "\nDid you mean: " + outcome.suggestions.map((name) => prefix + name).join(", ") + "?"
      : "";
    return "I do not recognize " + prefix + outcome.command + "." + suggestionText;
  }
  if (outcome.status === "forbidden") {
    return "You do not have permission to use that command.";
  }
  if (outcome.status === "failed") {
    if (outcome.reason === "handler-failed") {
      return "That command could not be completed. Please try again.";
    }
    return "I could not read that command. Check its format and try again.";
  }
  return null;
}

function limitText(text, maximum) {
  const normalized = text.trim();
  const characters = Array.from(normalized);
  if (characters.length <= maximum) return normalized;
  return characters.slice(0, maximum - 1).join("") + "…";
}

export class PrivateCommandResponder {
  #unsubscribe = null;
  #inFlight = new Set();
  #completed = new Map();

  constructor({
    eventBus,
    commandEngine,
    sendText,
    eventName = PRIVATE_MESSAGE_EVENT,
    maxReplyLength = 4096,
    dedupeLimit = 2000,
    logger = null
  } = {}) {
    if (!eventBus || typeof eventBus.on !== "function") {
      throw new TypeError("eventBus must implement on");
    }
    if (!commandEngine || typeof commandEngine.handle !== "function") {
      throw new TypeError("commandEngine must implement handle");
    }
    if (typeof sendText !== "function") throw new TypeError("sendText must be a function");
    if (typeof eventName !== "string" || eventName.trim() === "") {
      throw new TypeError("eventName must be a non-empty string");
    }
    if (!Number.isInteger(maxReplyLength) || maxReplyLength < 2 || maxReplyLength > 16384) {
      throw new RangeError("maxReplyLength must be an integer from 2 to 16384");
    }
    if (!Number.isInteger(dedupeLimit) || dedupeLimit < 1 || dedupeLimit > 100000) {
      throw new RangeError("dedupeLimit must be an integer from 1 to 100000");
    }

    this.eventBus = eventBus;
    this.commandEngine = commandEngine;
    this.sendText = sendText;
    this.eventName = eventName;
    this.maxReplyLength = maxReplyLength;
    this.dedupeLimit = dedupeLimit;
    this.logger = logger;
  }

  start() {
    if (this.#unsubscribe) return this;
    this.#unsubscribe = this.eventBus.on(this.eventName, (event) => this.handle(event));
    return this;
  }

  async handle(event) {
    if (!isPrivateInboundEvent(event)) return ignored("not-private-inbound");

    const messageId = typeof event.messageId === "string" && event.messageId.trim()
      ? event.messageId.trim()
      : null;
    const dedupeKey = messageId ? event.chatJid + "\u0000" + messageId : null;

    if (dedupeKey && (this.#inFlight.has(dedupeKey) || this.#completed.has(dedupeKey))) {
      return ignored("duplicate-message");
    }
    if (dedupeKey) this.#inFlight.add(dedupeKey);

    try {
      const outcome = await this.#process(event);
      if (dedupeKey) this.#rememberCompleted(dedupeKey);
      return outcome;
    } finally {
      if (dedupeKey) this.#inFlight.delete(dedupeKey);
    }
  }

  async #process(event) {
    let outcome;
    try {
      outcome = await this.commandEngine.handle(event);
    } catch {
      this.logger?.error?.("Private command processing failed.");
      return { status: "failed", reason: "handler-failed" };
    }

    const prefix = typeof this.commandEngine.prefix === "string"
      ? this.commandEngine.prefix
      : ".";
    const reply = formatPrivateCommandReply(outcome, { prefix });
    if (!reply) return outcome;

    const boundedReply = limitText(reply, this.maxReplyLength);
    try {
      await this.sendText(event.chatJid, boundedReply);
      return {
        status: "replied",
        command: typeof outcome?.command === "string" ? outcome.command : null,
        reply: boundedReply
      };
    } catch {
      this.logger?.warn?.("Private command reply delivery failed.");
      return {
        status: "delivery-failed",
        command: typeof outcome?.command === "string" ? outcome.command : null
      };
    }
  }

  #rememberCompleted(key) {
    this.#completed.delete(key);
    this.#completed.set(key, true);
    while (this.#completed.size > this.dedupeLimit) {
      const oldest = this.#completed.keys().next().value;
      this.#completed.delete(oldest);
    }
  }

  stop() {
    if (!this.#unsubscribe) return;
    const unsubscribe = this.#unsubscribe;
    this.#unsubscribe = null;
    unsubscribe();
  }
}

function ignored(reason) {
  return { status: "ignored", reason };
}
