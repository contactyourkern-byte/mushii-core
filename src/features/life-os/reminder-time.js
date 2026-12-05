export const MIN_REMINDER_DELAY_MS = 5_000;
export const MAX_REMINDER_DELAY_MS = 7 * 24 * 60 * 60 * 1_000;

const UNIT_MS = Object.freeze({
  s: 1_000,
  m: 60 * 1_000,
  h: 60 * 60 * 1_000,
  d: 24 * 60 * 60 * 1_000
});

export function parseReminderDelay(value) {
  if (typeof value !== "string") {
    throw new TypeError("Reminder time must be a string such as 30s, 10m, 2h or 1d.");
  }

  const match = /^(\d+)(s|m|h|d)$/i.exec(value);
  if (!match) {
    throw new TypeError("Use a relative time such as 30s, 10m, 2h or 1d.");
  }

  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  const delayMs = amount * UNIT_MS[unit];

  if (!Number.isSafeInteger(delayMs)) {
    throw new RangeError("Reminder time is outside the supported range.");
  }
  if (delayMs < MIN_REMINDER_DELAY_MS) {
    throw new RangeError("The minimum reminder time is 5 seconds.");
  }
  if (delayMs > MAX_REMINDER_DELAY_MS) {
    throw new RangeError("The maximum reminder time is 7 days.");
  }

  return delayMs;
}

export function formatReminderDuration(milliseconds) {
  if (!Number.isFinite(milliseconds) || milliseconds < 0) {
    throw new TypeError("Duration must be a non-negative finite number.");
  }

  let remaining = Math.ceil(milliseconds / 1_000);
  if (remaining === 0) return "less than 1s";

  const units = [
    ["d", 86_400],
    ["h", 3_600],
    ["m", 60],
    ["s", 1]
  ];
  const parts = [];

  for (const [label, secondsPerUnit] of units) {
    const value = Math.floor(remaining / secondsPerUnit);
    if (value > 0) {
      parts.push(value + label);
      remaining %= secondsPerUnit;
    }
  }

  return parts.join(" ");
}

export function formatReminderDateTime(timestamp, timezone = "Africa/Kigali") {
  if (!Number.isFinite(timestamp)) {
    throw new TypeError("Reminder timestamp must be a finite number.");
  }

  return new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    dateStyle: "medium",
    timeStyle: "short"
  }).format(new Date(timestamp));
}
