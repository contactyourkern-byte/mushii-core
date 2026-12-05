const MAX_TITLE_LENGTH = 40;

export function normalizeNoteTitle(value) {
  if (typeof value !== "string") {
    throw new TypeError("Note title must be text.");
  }

  const title = value.normalize("NFKC").trim().toLowerCase();
  const key = title.replace(/\s+/gu, "_").slice(0, MAX_TITLE_LENGTH);

  if (!key || !/[\p{L}\p{N}]/u.test(key)) {
    throw new TypeError("Enter a note title containing at least one letter or number.");
  }
  if (/[\u0000-\u001F\u007F]/u.test(key)) {
    throw new TypeError("Note titles cannot contain control characters.");
  }

  return key;
}

export function validateNoteContent(value) {
  if (typeof value !== "string") {
    throw new TypeError("Note content must be text.");
  }

  const content = value.trim();
  if (!content) throw new TypeError("Note content cannot be empty.");
  if (content.length > 10_000) {
    throw new RangeError("Note content cannot exceed 10,000 characters.");
  }
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u.test(content)) {
    throw new TypeError("Note content contains unsupported control characters.");
  }

  return content;
}

export const MAX_NOTES_PER_OWNER = 100;
