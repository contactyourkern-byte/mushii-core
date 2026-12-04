const LEVELS = Object.freeze({ debug: 10, info: 20, warn: 30, error: 40 });
const SECRET_KEY = /(session|token|password|secret|api.?key|authorization|cookie)/i;

function redact(value, depth = 0) {
  if (depth > 5) return "[DEPTH_LIMIT]";
  if (value instanceof Error) return { name: value.name, message: "[ERROR_DETAILS_SUPPRESSED]" };
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [
      key,
      SECRET_KEY.test(key) ? "[REDACTED]" : redact(item, depth + 1)
    ]));
  }
  return value;
}

export function createLogger({ level = "info", scope = "mushii" } = {}) {
  if (!(level in LEVELS)) throw new TypeError("Unknown log level");
  const threshold = LEVELS[level];

  function write(name, message, metadata) {
    if (LEVELS[name] < threshold) return;
    const record = {
      time: new Date().toISOString(),
      level: name,
      scope,
      message: String(message),
      ...(metadata === undefined ? {} : { metadata: redact(metadata) })
    };
    const line = JSON.stringify(record);
    if (name === "error") console.error(line);
    else if (name === "warn") console.warn(line);
    else console.log(line);
  }

  return Object.freeze({
    debug: (message, metadata) => write("debug", message, metadata),
    info: (message, metadata) => write("info", message, metadata),
    warn: (message, metadata) => write("warn", message, metadata),
    error: (message, metadata) => write("error", message, metadata)
  });
}
