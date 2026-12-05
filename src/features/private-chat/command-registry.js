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

function levenshteinDistance(left, right) {
  const matrix = Array.from(
    { length: left.length + 1 },
    () => Array(right.length + 1).fill(0)
  );

  for (let row = 0; row <= left.length; row += 1) matrix[row][0] = row;
  for (let column = 0; column <= right.length; column += 1) matrix[0][column] = column;

  for (let row = 1; row <= left.length; row += 1) {
    for (let column = 1; column <= right.length; column += 1) {
      const cost = left[row - 1] === right[column - 1] ? 0 : 1;
      matrix[row][column] = Math.min(
        matrix[row - 1][column] + 1,
        matrix[row][column - 1] + 1,
        matrix[row - 1][column - 1] + cost
      );

      // Treat one adjacent transposition as a single typo (for example, "pign" -> "ping").
      if (row > 1 && column > 1 &&
          left[row - 1] === right[column - 2] &&
          left[row - 2] === right[column - 1]) {
        matrix[row][column] = Math.min(
          matrix[row][column],
          matrix[row - 2][column - 2] + 1
        );
      }
    }
  }

  return matrix[left.length][right.length];
}

function publicDefinition(command) {
  return {
    name: command.name,
    aliases: [...command.aliases],
    category: command.category,
    description: command.description,
    usage: command.usage,
    access: command.access
  };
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

    const category = typeof definition.category === "string" && definition.category.trim()
      ? definition.category.trim()
      : "Other";

    const command = Object.freeze({
      name,
      aliases: Object.freeze(normalizedAliases),
      category,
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

  list({ includeOwner = true, category } = {}) {
    return [...this.#commands.values()]
      .filter((command) => includeOwner || command.access !== "owner")
      .filter((command) => !category || command.category.toLowerCase() === String(category).toLowerCase())
      .map(publicDefinition);
  }

  categories({ includeOwner = true } = {}) {
    const counts = new Map();
    for (const command of this.#commands.values()) {
      if (!includeOwner && command.access === "owner") continue;
      counts.set(command.category, (counts.get(command.category) ?? 0) + 1);
    }
    return [...counts.entries()].map(([name, count], index) => ({
      id: index + 1,
      name,
      count
    }));
  }

  suggest(name, { limit = 3 } = {}) {
    if (typeof name !== "string" || !/^[a-z0-9_-]{1,32}$/i.test(name)) return [];
    const query = name.toLowerCase();
    const unique = new Set(this.#names.keys());
    const threshold = query.length <= 4 ? 1 : 2;

    return [...unique]
      .map((candidate) => ({
        candidate,
        distance: levenshteinDistance(query, candidate)
      }))
      .filter(({ distance }) => distance > 0 && distance <= threshold)
      .sort((left, right) =>
        left.distance - right.distance || left.candidate.localeCompare(right.candidate)
      )
      .slice(0, Math.max(0, Math.min(5, limit)))
      .map(({ candidate }) => candidate);
  }

  get size() {
    return this.#commands.size;
  }
}

export function createHelpCommand(registry, { prefix = "." } = {}) {
  if (!registry || typeof registry.list !== "function" || typeof registry.resolve !== "function") {
    throw new TypeError("A command registry is required");
  }

  return {
    name: "help",
    aliases: ["h"],
    category: "Bot Info",
    description: "Show available commands or detailed help for one command",
    usage: prefix + "help [command]",
    access: "user",
    execute: ({ isOwner = false, args = [] } = {}) => {
      const target = typeof args[0] === "string" ? registry.resolve(args[0]) : null;
      if (args.length > 0) {
        if (!target) {
          return {
            prefix,
            notFound: args[0],
            suggestions: registry.suggest(args[0])
          };
        }
        if (target.access === "owner" && !isOwner) {
          return { prefix, forbidden: target.name };
        }
        return { prefix, command: publicDefinition(target) };
      }
      return {
        prefix,
        commands: registry.list({ includeOwner: isOwner }),
        categories: registry.categories({ includeOwner: isOwner })
      };
    }
  };
}

export function createMenuCommand(registry, { prefix = "." } = {}) {
  if (!registry || typeof registry.list !== "function" || typeof registry.categories !== "function") {
    throw new TypeError("A command registry is required");
  }

  return {
    name: "menu",
    aliases: ["commands"],
    category: "Bot Info",
    description: "Browse available MUSHII commands by category",
    usage: prefix + "menu [category number or name]",
    access: "user",
    execute: ({ isOwner = false, args = [] } = {}) => {
      const categories = registry.categories({ includeOwner: isOwner });
      if (args.length === 0) {
        return {
          prefix,
          totalCommands: registry.list({ includeOwner: isOwner }).length,
          categories
        };
      }

      const requested = args.join(" ").trim();
      const category = /^\d+$/.test(requested)
        ? categories[Number(requested) - 1]
        : categories.find((item) => item.name.toLowerCase() === requested.toLowerCase());

      if (!category) {
        return {
          prefix,
          notFound: requested,
          categories
        };
      }

      return {
        prefix,
        category: category.name,
        commands: registry.list({
          includeOwner: isOwner,
          category: category.name
        })
      };
    }
  };
}
