const DEFAULTS = Object.freeze({
  nodeEnv: "development",
  port: 3000,
  logLevel: "info",
  timezone: "Africa/Kigali",
  whatsappEnabled: false,
  whatsappAuthDir: "./data/auth",
  whatsappAuthEncryptionKey: "",
  ownerNumber: ""
});

const LOG_LEVELS = new Set(["debug", "info", "warn", "error"]);
const BASE64_32_BYTE_KEY = /^[A-Za-z0-9+/]{43}=$/;

function parseBoolean(value, fallback) {
  if (value === undefined || value === "") return fallback;
  if (value === "true") return true;
  if (value === "false") return false;
  throw new TypeError("WHATSAPP_ENABLED must be true or false");
}

function parseAuthEncryptionKey(value) {
  if (value === undefined || value === "") return DEFAULTS.whatsappAuthEncryptionKey;
  if (typeof value !== "string" || !BASE64_32_BYTE_KEY.test(value)) {
    throw new TypeError("MUSHII_AUTH_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
  }

  const decoded = Buffer.from(value, "base64");
  if (decoded.length !== 32 || decoded.toString("base64") !== value) {
    throw new TypeError("MUSHII_AUTH_ENCRYPTION_KEY must be a canonical base64-encoded 32-byte key.");
  }

  // Keep the canonical secret string in config; the encrypted store converts
  // it into a Buffer at its boundary. Never include this value in log metadata.
  return value;
}

export function loadConfig(env = process.env) {
  const portValue = env.PORT === undefined || env.PORT === "" ? DEFAULTS.port : Number(env.PORT);
  if (!Number.isInteger(portValue) || portValue < 1 || portValue > 65535) {
    throw new RangeError("PORT must be an integer between 1 and 65535");
  }

  const logLevel = env.LOG_LEVEL || DEFAULTS.logLevel;
  if (!LOG_LEVELS.has(logLevel)) {
    throw new TypeError("LOG_LEVEL must be one of: " + [...LOG_LEVELS].join(", "));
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
    whatsappAuthEncryptionKey: parseAuthEncryptionKey(env.MUSHII_AUTH_ENCRYPTION_KEY),
    ownerNumber: env.MUSHII_OWNER_NUMBER || DEFAULTS.ownerNumber
  });
}
