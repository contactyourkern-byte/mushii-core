import makeWASocket from "@whiskeysockets/baileys";

// The only module that imports Baileys. The caller must explicitly invoke this
// factory after loading an existing auth state through a private auth store.
export function createBaileysSocket(options) {
  return makeWASocket(options);
}
