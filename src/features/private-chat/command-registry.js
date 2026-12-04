const COMMAND_NAME_PATTERN = /^[a-z0-9][a-z0-9_-]{0,31}$/;

function normalizeName(value, fieldName) {
  if (typeof value !== "string") {
    throw new TypeError(fieldName + " must be a string");
  }
  const name = value.toLowerCase();
  if (!COMMAND_NAME_PATTERN.test(name)) {
    throw new TypeError(fieldName + " is not a valid command name");
  }
  return name;
}

export class CommandRegistry {
  #commands = new Map();
  #names = new Map();

  register(definition) {
    if (!definition || typeof definition !== "object") {
      throw new TypeError("Command definition must be an object");
    }

    const name = normalizeName(definition.name, "Command name");
    const aliases = definition.aliases ?? [];
    if (!Array.isArray(aliases)) {
      throw new TypeError("Command aliases must be an array");
    }

    const normalizedAliases = aliases.map((alias) => normalizeName(alias, "Command alias"));
    const allNames = [name, ...normalizedAliases];
    if (new Set(allNames).size !== allNames.length) {
      throw new Error("Command name and aliases must be unique");
    }

    for (const candidate of allNames) {
      if (this.#names.has(candidate)) {
        throw new Error("Command name or alias is already registered");
      }
    }

    if (typeof definition.execute !== "function") {
      throw new TypeError("Command execute must be a function");
    }

    const access = definition.access ?? "user";
    if (access !== "user" && access !== "owner") {
      throw new TypeError("Command access must be user or owner");
    }

    const command = Object.freeze({
      name,
      aliases: Object.freeze(normalizedAliases),
      description: typeof definition.description === "string" ? definition.description : "",
      usage: typeof definition.usage === "string" ? definition.usage : "",
      access,
      execute: definition.execute
    });

    this.#commands.set(name, command);
    for (const candidate of allNames) this.#names.set(candidate, name);
    return command;
  }

  resolve(name) {
    if (typeof name !== "string") return null;
    const canonical = this.#names.get(name.toLowerCase());
    return canonical ? this.#commands.get(canonical) ?? null : null;
  }

  list({ includeOwner = true } = {}) {
    return [...this.#commands.values()]
      .filter((command) => includeOwner || command.access !== "owner")
      .map(({ name, aliases, description, usage, access }) => ({
        name,
        aliases: [...aliases],
        description,
        usage,
        access
      }));
  }

  get size() {
    return this.#commands.size;
  }
}

export function createHelpCommand(registry, { prefix = "." } = {}) {
  if (!registry || typeof registry.list !== "function") {
    throw new TypeError("A command registry is required");
  }

  return {
    name: "help",
    aliases: ["h"],
    description: "Show available MUSHII commands",
    usage: prefix + "help",
    access: "user",
    execute: ({ isOwner = false } = {}) => ({
      prefix,
      commands: registry.list({ includeOwner: isOwner })
    })
  };
}
