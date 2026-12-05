import {
  normalizeNoteTitle,
  validateNoteContent
} from "./note-utils.js";

const DIRECT_JID_PATTERN = /^\d{5,20}@(s\.whatsapp\.net|lid)$/;

function assertPrivateContext({ senderJid, chatJid } = {}) {
  if (typeof senderJid !== "string" || !DIRECT_JID_PATTERN.test(senderJid) ||
      typeof chatJid !== "string" || !DIRECT_JID_PATTERN.test(chatJid)) {
    throw new TypeError("Personal notes are available in direct private chats only.");
  }
}

function splitTitleAndContent(rawArgs) {
  if (typeof rawArgs !== "string") {
    return { error: "Use a title, a vertical bar (|), and the note content." };
  }
  const separator = rawArgs.indexOf("|");
  if (separator < 0) {
    return { error: "Use: <title> | <content>" };
  }

  const title = rawArgs.slice(0, separator).trim();
  const content = rawArgs.slice(separator + 1).trim();

  try {
    return {
      title: normalizeNoteTitle(title),
      content: validateNoteContent(content)
    };
  } catch (error) {
    return { error: error.message };
  }
}

function shortDate(timestamp, timezone) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    dateStyle: "medium"
  }).format(new Date(timestamp));
}

export function createNoteCommands(registry, {
  store,
  prefix = ".",
  timezone = "Africa/Kigali"
} = {}) {
  if (!registry || typeof registry.register !== "function") {
    throw new TypeError("A command registry is required.");
  }
  if (!store || typeof store.list !== "function" || typeof store.get !== "function" ||
      typeof store.create !== "function" || typeof store.update !== "function" ||
      typeof store.delete !== "function" || typeof store.deleteAll !== "function") {
    throw new TypeError("A note store is required.");
  }

  const definitions = [
    {
      name: "addnote",
      aliases: ["savenote"],
      category: "Life OS",
      description: "Save a personal private note",
      usage: prefix + "addnote <title> | <content>",
      execute: async ({ rawArgs, senderJid, chatJid } = {}) => {
        try {
          assertPrivateContext({ senderJid, chatJid });
        } catch (error) {
          return { error: "private-only", text: error.message };
        }

        const parsed = splitTitleAndContent(rawArgs);
        if (parsed.error) {
          return {
            error: "usage",
            text: "📒 Usage: " + prefix + "addnote <title> | <content>\n" +
              "Example: " + prefix + "addnote shopping | milk, bread, eggs\n\n" +
              parsed.error
          };
        }

        try {
          const note = await store.create(senderJid, parsed.title, parsed.content);
          return {
            status: "saved",
            title: note.title,
            text: "✅ Note saved: *" + note.title + "*\n" +
              "Use " + prefix + "getnote " + note.title + " to read it."
          };
        } catch (error) {
          const message = /already exists/i.test(error.message)
            ? "A note with this title already exists. Use " + prefix + "updatenote to change it."
            : error instanceof RangeError
              ? error.message
              : "The note could not be saved. Please try again.";
          return { error: "save-failed", text: "❌ " + message };
        }
      }
    },
    {
      name: "notes",
      aliases: ["getnotes"],
      category: "Life OS",
      description: "List your saved personal notes",
      usage: prefix + "notes",
      execute: async ({ senderJid, chatJid } = {}) => {
        try {
          assertPrivateContext({ senderJid, chatJid });
          const notes = await store.list(senderJid);
          if (notes.length === 0) {
            return {
              status: "empty",
              notes: [],
              text: "📒 You have no saved notes.\nCreate one with " +
                prefix + "addnote <title> | <content>."
            };
          }

          const lines = notes.map((note, index) =>
            (index + 1) + ". *" + note.title + "*"
          );
          return {
            status: "listed",
            notes: notes.map((note) => ({
              title: note.title,
              updatedAt: note.updatedAt
            })),
            text: "📒 Your notes (" + notes.length + ")\n\n" +
              lines.join("\n") + "\n\nUse " + prefix + "getnote <title> to read one."
          };
        } catch {
          return {
            error: "list-failed",
            text: "❌ Your private notes could not be loaded."
          };
        }
      }
    },
    {
      name: "getnote",
      category: "Life OS",
      description: "Read one of your saved personal notes",
      usage: prefix + "getnote <title>",
      execute: async ({ args = [], rawArgs = "", senderJid, chatJid } = {}) => {
        try {
          assertPrivateContext({ senderJid, chatJid });
          const titleInput = rawArgs.trim() || args.join(" ").trim();
          if (!titleInput) {
            return {
              error: "usage",
              text: "Usage: " + prefix + "getnote <title>"
            };
          }

          const note = await store.get(senderJid, titleInput);
          if (!note) {
            return {
              error: "not-found",
              text: "That note was not found. Use " + prefix + "notes to see your list."
            };
          }

          return {
            status: "found",
            title: note.title,
            content: note.content,
            text: "📌 *" + note.title + "*\n\n" + note.content +
              "\n\n_Last updated: " + shortDate(note.updatedAt, timezone) + "_"
          };
        } catch (error) {
          return {
            error: "read-failed",
            text: error instanceof TypeError && /private chats only/i.test(error.message)
              ? error.message
              : "❌ That private note could not be read."
          };
        }
      }
    },
    {
      name: "updatenote",
      aliases: ["editnote"],
      category: "Life OS",
      description: "Update the content of one of your saved notes",
      usage: prefix + "updatenote <title> | <new content>",
      execute: async ({ rawArgs, senderJid, chatJid } = {}) => {
        try {
          assertPrivateContext({ senderJid, chatJid });
        } catch (error) {
          return { error: "private-only", text: error.message };
        }

        const parsed = splitTitleAndContent(rawArgs);
        if (parsed.error) {
          return {
            error: "usage",
            text: "Usage: " + prefix + "updatenote <title> | <new content>\n" +
              parsed.error
          };
        }

        try {
          const note = await store.update(senderJid, parsed.title, parsed.content);
          if (!note) {
            return {
              error: "not-found",
              text: "That note was not found. Use " + prefix + "notes to see your list."
            };
          }
          return {
            status: "updated",
            title: note.title,
            text: "✅ Note *" + note.title + "* updated."
          };
        } catch {
          return {
            error: "update-failed",
            text: "❌ The note could not be updated. Please try again."
          };
        }
      }
    },
    {
      name: "delnote",
      aliases: ["deletenote"],
      category: "Life OS",
      description: "Delete one of your saved personal notes",
      usage: prefix + "delnote <title>",
      execute: async ({ args = [], rawArgs = "", senderJid, chatJid } = {}) => {
        try {
          assertPrivateContext({ senderJid, chatJid });
          const title = rawArgs.trim() || args.join(" ").trim();
          if (!title) {
            return {
              error: "usage",
              text: "Usage: " + prefix + "delnote <title>"
            };
          }
          const deleted = await store.delete(senderJid, title);
          if (!deleted) {
            return {
              error: "not-found",
              text: "That note was not found. Use " + prefix + "notes to see your list."
            };
          }
          return {
            status: "deleted",
            title: normalizeNoteTitle(title),
            text: "🗑️ Note deleted: *" + normalizeNoteTitle(title) + "*"
          };
        } catch (error) {
          return {
            error: "delete-failed",
            text: error instanceof TypeError && /private chats only/i.test(error.message)
              ? error.message
              : "❌ The note could not be deleted."
          };
        }
      }
    },
    {
      name: "delallnotes",
      category: "Life OS",
      description: "Delete all of your own personal notes after confirmation",
      usage: prefix + "delallnotes confirm",
      execute: async ({ args = [], senderJid, chatJid } = {}) => {
        try {
          assertPrivateContext({ senderJid, chatJid });
        } catch (error) {
          return { error: "private-only", text: error.message };
        }

        if (args.length !== 1 || args[0].toLowerCase() !== "confirm") {
          return {
            status: "confirmation-required",
            text: "⚠️ This deletes all your personal notes. To confirm, send " +
              prefix + "delallnotes confirm."
          };
        }

        try {
          const deletedCount = await store.deleteAll(senderJid);
          return {
            status: "cleared",
            deletedCount,
            text: "🗑️ Deleted " + deletedCount + " of your personal note(s)."
          };
        } catch {
          return {
            error: "clear-failed",
            text: "❌ Your notes could not be cleared."
          };
        }
      }
    }
  ];

  return definitions.map((definition) => registry.register(definition));
}
