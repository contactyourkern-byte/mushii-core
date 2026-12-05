import { CommandRegistry } from "./command-registry.js";
import { PrivateChatCommandEngine } from "./command-engine.js";
import { createReferenceCommands } from "./default-commands.js";
import { PrivateCommandResponder } from "./command-responder.js";

/**
 * Build one private command runtime and register feature command packs into its shared registry.
 * Registrars must be synchronous functions that accept the CommandRegistry.
 */
export function createPrivateCommandRuntime({
  eventBus,
  sendText,
  prefix = ".",
  isOwner = () => false,
  random = Math.random,
  uptimeSeconds = () => process.uptime(),
  commandRegistrars = [],
  maxReplyLength = 4096,
  dedupeLimit = 2000,
  logger = null
} = {}) {
  if (!Array.isArray(commandRegistrars)) {
    throw new TypeError("commandRegistrars must be an array of synchronous functions.");
  }

  const registry = new CommandRegistry();
  createReferenceCommands(registry, { prefix, random, uptimeSeconds });

  for (const registerCommands of commandRegistrars) {
    if (typeof registerCommands !== "function") {
      throw new TypeError("Each command registrar must be a function.");
    }
    if (registerCommands.constructor?.name === "AsyncFunction") {
      throw new TypeError("Command registrars must be synchronous.");
    }

    const registration = registerCommands(registry);
    if (registration && typeof registration.then === "function") {
      void Promise.resolve(registration).catch(() => {});
      throw new TypeError("Command registrars must finish synchronously.");
    }
  }

  const commandEngine = new PrivateChatCommandEngine({
    eventBus,
    registry,
    prefix,
    isOwner,
    logger
  });
  const responder = new PrivateCommandResponder({
    eventBus,
    commandEngine,
    sendText,
    maxReplyLength,
    dedupeLimit,
    logger
  });

  let started = false;
  const runtime = {
    registry,
    commandEngine,
    responder,
    start() {
      if (started) return runtime;
      responder.start();
      started = true;
      return runtime;
    },
    stop() {
      if (!started) return runtime;
      responder.stop();
      started = false;
      return runtime;
    },
    get started() {
      return started;
    }
  };

  return Object.freeze(runtime);
}
