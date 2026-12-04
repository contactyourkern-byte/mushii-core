export const WHATSAPP_STATUS_JID = "status@broadcast";

const DIRECT_JID_PATTERN = /^\d{5,20}@(s\.whatsapp\.net|lid)$/;

export function isPrivateWhatsAppJid(jid) {
  return typeof jid === "string" && DIRECT_JID_PATTERN.test(jid);
}

export function getWhatsAppJidKind(jid) {
  if (jid === WHATSAPP_STATUS_JID) return "status";
  if (isPrivateWhatsAppJid(jid)) return "private";
  return "unsupported";
}
