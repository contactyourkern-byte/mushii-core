import makeWASocket, { initAuthCreds } from "@whiskeysockets/baileys";

// The only module that imports Baileys. The caller must explicitly invoke this
// factory after loading or creating auth state through a private auth store.
export function createBaileysSocket(options) {
  return makeWASocket({
    ...options,
    // Pairing codes are displayed by the local owner CLI; never print QR data.
    printQRInTerminal: false
  });
}

// Credential creation is exposed as an explicit dependency for the pairing
// flow; it is never called during normal application startup.
export { initAuthCreds };
