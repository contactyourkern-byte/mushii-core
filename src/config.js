const DEFAULTS = Object.freeze({
  nodeEnv: "development",
  port: 3000,
  logLevel: "info",
  timezone: "Africa/Kigali",
  whatsappEnabled: false,
  whatsappAuthDir: "./data/auth",
  ownerNumber: ""
});

const LOG_LEVELS = new Set(["debug", "info", "warn", "error"]);

function parseBoolean(value, fallback) {
  if (value === undefined || value === "") return fallback;
  if (value === "true") return true;
  if (value === "false") return false;
  throw new TypeError("WHATSAPP_ENABLED must be true or false");
}

export function loadConfig(env = process.env) {
  const portValue = env.PORT === undefined || env.PORT === "" ? DEFAULTS.port : Number(env.PORT);
  if (!Number.isInteger(portValue) || portValue < 1 || portValue > 65535) {
    throw new RangeError("PORT must be an integer between 1 and 65535");
  }

  const logLevel = env.LOG_LEVEL || DEFAULTS.logLevel;
  if (!LOG_LEVELS.has(logLevel)) {
    throw new TypeError(`LOG_LEVEL must be one of: ${[...LOG_LEVELS].join(", ")}`);
  }

  const timezone = env.MUSHII_TIMEZONE || DEFAULTS.timezone;
  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone });
  } catch {
    throw new TypeError("MUSHII_TIMEZONE must be a valid IANA timezone");
  }

  return Object.freeze({
    nodeEnv: env.NODE_ENV || DEFAULTS.nodeEnv,
    port: portValue,
    logLevel,
    timezone,
    whatsappEnabled: parseBoolean(env.WHATSAPP_ENABLED, DEFAULTS.whatsappEnabled),
    whatsappAuthDir: env.WHATSAPP_AUTH_DIR || DEFAULTS.whatsappAuthDir,
    ownerNumber: env.MUSHII_OWNER_NUMBER || DEFAULTS.ownerNumber
  });
}
