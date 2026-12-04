function tokenize(source) {
  const tokens = [];
  let token = "";
  let quote = null;
  let escaped = false;
  let tokenStarted = false;

  for (const character of source) {
    if (escaped) {
      token += character;
      tokenStarted = true;
      escaped = false;
      continue;
    }

    if (character === "\\") {
      escaped = true;
      tokenStarted = true;
      continue;
    }

    if (quote) {
      if (character === quote) {
        quote = null;
      } else {
        token += character;
      }
      tokenStarted = true;
      continue;
    }

    if (character === "\"" || character === "'") {
      quote = character;
      tokenStarted = true;
      continue;
    }

    if (/\s/.test(character)) {
      if (tokenStarted) {
        tokens.push(token);
        token = "";
        tokenStarted = false;
      }
      continue;
    }

    token += character;
    tokenStarted = true;
  }

  if (escaped) token += "\\";
  if (quote) return null;
  if (tokenStarted) tokens.push(token);
  return tokens;
}

export function parseCommand(text, { prefix = "." } = {}) {
  if (typeof prefix !== "string" || prefix.length === 0 || /\s/.test(prefix)) {
    throw new TypeError("Command prefix must be a non-empty string without whitespace");
  }
  if (typeof text !== "string") return null;

  const input = text.trimStart();
  if (!input.startsWith(prefix)) return null;

  const source = input.slice(prefix.length).trim();
  if (source === "") {
    return { valid: false, reason: "empty-command" };
  }

  const tokens = tokenize(source);
  if (!tokens) return { valid: false, reason: "unclosed-quote" };
  if (tokens.length === 0) return { valid: false, reason: "empty-command" };

  const [rawName, ...args] = tokens;
  const name = rawName.toLowerCase();

  if (!/^[a-z0-9][a-z0-9_-]{0,31}$/.test(name)) {
    return { valid: false, reason: "invalid-command-name" };
  }

  const rawArgs = source.replace(/^\S+/, "").trim();

  return {
    valid: true,
    name,
    args,
    rawArgs
  };
}
