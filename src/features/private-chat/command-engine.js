import { parseCommand } from "./command-parser.js";

export const PRIVATE_MESSAGE_EVENT = "whatsapp.private-message";

function ignored(reason) {
  return { status: "ignored", reason };
}

function commandHelp(command, prefix) {
  return {
    name: command.name,
    aliases: [...command.aliases],
    category: command.category,
    description: command.description,
    usage: command.usage || prefix + command.name,
    access: command.access
  };
}

export class PrivateChatCommandEngine {
  #unsubscribe = null;

  constructor({ eventBus, registry, prefix = ".", isOwner = () => false, eventName = PRIVATE_MESSAGE_EVENT, logger = null }) {
    if (!eventBus || typeof eventBus.on !== "function") throw new TypeError("eventBus must implement on");
    if (!registry || typeof registry.resolve !== "function") throw new TypeError("registry must implement resolve");
    if (typeof isOwner !== "function") throw new TypeError("isOwner must be a function");
    if (typeof eventName !== "string" || eventName.trim() === "") throw new TypeError("eventName must be a non-empty string");

    parseCommand("", { prefix });
    this.eventBus = eventBus;
    this.registry = registry;
    this.prefix = prefix;
    this.isOwner = isOwner;
    this.eventName = eventName;
    this.logger = logger;
  }

  start() {
    if (this.#unsubscribe) return this;
    this.#unsubscribe = this.eventBus.on(this.eventName, (event) => this.handle(event));
    return this;
  }

  async handle(event) {
    if (!event || event.kind !== "private" || event.fromMe === true || event.direction === "outgoing") {
      return ignored("not-private-inbound");
    }
    if (typeof event.chatJid !== "string" || typeof event.senderJid !== "string") return ignored("invalid-private-event");
    if (typeof event.text !== "string") return ignored("not-text");

    let parsed;
    try { parsed = parseCommand(event.text, { prefix: this.prefix }); }
    catch { return { status: "failed", reason: "invalid-engine-configuration" }; }
    if (parsed === null) return { status: "not-command" };
    if (!parsed.valid) return { status: "failed", reason: parsed.reason };

    const command = this.registry.resolve(parsed.name);
    if (!command) {
      const suggestions = this.registry.suggest?.(parsed.name) ?? [];
      return { status: "unknown-command", command: parsed.name, ...(suggestions.length ? { suggestions } : {}) };
    }

    let owner = false;
    try { owner = await this.isOwner(event.senderJid, event); }
    catch {
      this.logger?.warn?.("Private command authorization check failed.", { command: command.name });
      owner = false;
    }
    if (command.access === "owner" && owner !== true) return { status: "forbidden", command: command.name };

    // Preserve the reference bots: both ".help <command>" and "<command> help" work.
    if (/^(?:help|\\?)$/i.test(parsed.args[0] ?? "")) {
      return { status: "help", command: command.name, result: commandHelp(command, this.prefix) };
    }

    const context = Object.freeze({
      command: command.name,
      alias: parsed.name === command.name ? null : parsed.name,
      args: Object.freeze([...parsed.args]),
      rawArgs: parsed.rawArgs,
      senderJid: event.senderJid,
      chatJid: event.chatJid,
      messageId: typeof event.messageId === "string" ? event.messageId : null,
      isOwner: owner === true
    });

    try {
      const result = await command.execute(context);
      return { status: "executed", command: command.name, result };
    } catch {
      this.logger?.error?.("Private command handler failed.", { command: command.name });
      return { status: "failed", command: command.name, reason: "handler-failed" };
    }
  }

  stop() {
    if (!this.#unsubscribe) return;
    const unsubscribe = this.#unsubscribe;
    this.#unsubscribe = null;
    unsubscribe();
  }
}
