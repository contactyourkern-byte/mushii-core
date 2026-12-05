import {
  formatReminderDateTime,
  formatReminderDuration,
  parseReminderDelay
} from "./reminder-time.js";

function shortId(id) {
  return id.slice(0, 8);
}

function friendlyStoreError(error) {
  if (error instanceof RangeError && /active reminder limit/i.test(error.message)) {
    return "You have reached the active reminder limit. Cancel one before adding another.";
  }
  return "The reminder could not be saved. Please try again.";
}

export function createReminderCommands(registry, {
  service,
  prefix = ".",
  timezone = "Africa/Kigali",
  clock = Date.now
} = {}) {
  if (!registry || typeof registry.register !== "function") {
    throw new TypeError("A command registry is required.");
  }
  if (!service || typeof service.create !== "function" ||
      typeof service.listForOwner !== "function" ||
      typeof service.cancel !== "function") {
    throw new TypeError("A reminder service is required.");
  }
  if (typeof clock !== "function") {
    throw new TypeError("clock must be a function.");
  }

  const definitions = [
    {
      name: "remind",
      aliases: ["remindme", "reminder"],
      category: "Life OS",
      description: "Create a private one-time reminder",
      usage: prefix + "remind <time> <message>",
      execute: async ({ args = [], senderJid, chatJid } = {}) => {
        if (args.length < 2) {
          return {
            error: "usage",
            text: "⏰ Usage: " + prefix + "remind <time> <message>\nExamples: " +
              prefix + "remind 30s Check the oven | " +
              prefix + "remind 2h Call home"
          };
        }

        let delayMs;
        try {
          delayMs = parseReminderDelay(args[0]);
        } catch (error) {
          return {
            error: "invalid-time",
            text: "❌ " + error.message
          };
        }

        try {
          const reminder = await service.create({
            ownerJid: senderJid,
            chatJid,
            text: args.slice(1).join(" "),
            delayMs
          });
          return {
            status: "scheduled",
            reminderId: shortId(reminder.id),
            dueAt: reminder.dueAt,
            text: "✅ Reminder saved. I'll remind you in " +
              formatReminderDuration(delayMs) + " (" +
              formatReminderDateTime(reminder.dueAt, timezone) + ").\n" +
              "ID: " + shortId(reminder.id) + "\n" +
              "Use " + prefix + "myreminders to list it or " +
              prefix + "stopremind " + shortId(reminder.id) + " to cancel."
          };
        } catch (error) {
          return {
            error: "save-failed",
            text: "❌ " + friendlyStoreError(error)
          };
        }
      }
    },
    {
      name: "myreminders",
      aliases: ["reminders", "listreminders"],
      category: "Life OS",
      description: "List your active private reminders",
      usage: prefix + "myreminders",
      execute: async ({ senderJid } = {}) => {
        let reminders;
        try {
          reminders = await service.listForOwner(senderJid);
        } catch {
          return {
            error: "list-failed",
            text: "❌ Your reminders could not be loaded."
          };
        }

        if (reminders.length === 0) {
          return {
            status: "empty",
            reminders: [],
            text: "📭 You have no active reminders."
          };
        }

        const now = clock();
        const lines = reminders.map((reminder, index) =>
          (index + 1) + ". [" + shortId(reminder.id) + "] " +
          reminder.text + " — " +
          formatReminderDuration(Math.max(0, reminder.dueAt - now)) +
          " left (" + formatReminderDateTime(reminder.dueAt, timezone) + ")"
        );

        return {
          status: "listed",
          reminders: reminders.map((reminder) => ({
            id: shortId(reminder.id),
            text: reminder.text,
            dueAt: reminder.dueAt
          })),
          text: "⏰ Your active reminders (" + reminders.length + ")\n\n" +
            lines.join("\n") + "\n\nUse " + prefix +
            "stopremind <id> to cancel one."
        };
      }
    },
    {
      name: "stopremind",
      aliases: ["cancelreminder", "stopreminder"],
      category: "Life OS",
      description: "Cancel one of your own active reminders",
      usage: prefix + "stopremind <id>",
      execute: async ({ args = [], senderJid } = {}) => {
        if (args.length !== 1) {
          return {
            error: "usage",
            text: "Usage: " + prefix + "stopremind <reminder-id>\nUse " +
              prefix + "myreminders to see your reminder IDs."
          };
        }

        let result;
        try {
          result = await service.cancel(senderJid, args[0]);
        } catch {
          return {
            error: "cancel-failed",
            text: "❌ That reminder could not be cancelled."
          };
        }

        if (result.status === "ambiguous") {
          return {
            error: "ambiguous-id",
            text: "More than one reminder matches that ID. Copy a longer ID from " +
              prefix + "myreminders."
          };
        }
        if (result.status !== "cancelled") {
          return {
            error: "not-found",
            text: "No active reminder with that ID belongs to this chat."
          };
        }

        return {
          status: "cancelled",
          reminderId: shortId(result.id),
          text: "✅ Reminder " + shortId(result.id) + " cancelled."
        };
      }
    }
  ];

  return definitions.map((definition) => registry.register(definition));
}
