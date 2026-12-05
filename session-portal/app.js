const apiBaseUrl = String(window.MUSHII_PORTAL_CONFIG?.apiBaseUrl || "").trim().replace(/\/$/, "");
const apiBase = apiBaseUrl ? new URL(apiBaseUrl) : null;
const isLoopbackApi = Boolean(apiBase && ["localhost", "127.0.0.1", "[::1]"].includes(apiBase.hostname));
const loginForm = document.querySelector("#login-form");
const connectLocalButton = document.querySelector("#connect-local");
const ownerTokenInput = document.querySelector("#owner-token");
const loginButton = document.querySelector("#login-button");
const lockButton = document.querySelector("#lock-button");
const pairForm = document.querySelector("#pair-form");
const phoneInput = document.querySelector("#phone-number");
const pairButton = document.querySelector("#pair-button");
const message = document.querySelector("#portal-message");
const backendStatus = document.querySelector("#backend-status");
const connectionTitle = document.querySelector("#connection-title");
const connectionDetail = document.querySelector("#connection-detail");
const challengePanel = document.querySelector("#challenge-panel");
const pairingCode = document.querySelector("#pairing-code");
const challengeState = document.querySelector("#challenge-state");
const cancelButton = document.querySelector("#cancel-pairing");
const sessionPanel = document.querySelector("#session-panel");
const sessionTitle = document.querySelector("#session-title");
const sessionDetail = document.querySelector("#session-detail");

let ownerToken = null;
let backendReady = false;
let activeAttemptId = null;
let pollTimer = null;
let sessionPollTimer = null;
let busy = false;
let sessionPaired = false;

function setNotice(title, detail, kind = "info") {
  const mark = message.querySelector(".notice-mark");
  const heading = document.createElement("strong");
  const body = document.createElement("span");
  heading.textContent = title;
  body.textContent = detail;
  const paragraph = document.createElement("p");
  paragraph.append(heading, document.createElement("br"), body);
  mark.textContent = kind === "error" ? "!" : kind === "success" ? "✓" : "i";
  message.replaceChildren(mark, paragraph);
  message.dataset.kind = kind;
}

function setConnectionStatus(title, detail, kind = "offline") {
  connectionTitle.textContent = title;
  connectionDetail.textContent = detail;
  const card = document.querySelector("#connection-status");
  card.dataset.state = kind;
  backendStatus.dataset.state = kind;
  backendStatus.lastChild.textContent = " " + (kind === "online" ? "PRIVATE BACKEND READY" : kind === "connected" ? "WHATSAPP CONNECTED" : kind === "busy" ? "PAIRING IN PROGRESS" : "BACKEND STATUS");
}

function stopPolling() {
  if (pollTimer !== null) {
    clearTimeout(pollTimer);
    pollTimer = null;
  }
}

function stopSessionPolling() {
  if (sessionPollTimer !== null) {
    clearTimeout(sessionPollTimer);
    sessionPollTimer = null;
  }
}

function scheduleSessionPoll() {
  stopSessionPolling();
  if (!ownerToken || activeAttemptId) return;
  sessionPollTimer = setTimeout(async () => {
    if (!ownerToken || activeAttemptId) return;
    try {
      const payload = await request("/api/v1/session");
      showSession(payload.session);
      if (payload.activeAttempt) {
        activeAttemptId = payload.activeAttempt.id;
        setAuthenticated(true);
        showPairingCode(payload.activeAttempt.pairingCode || null, true);
        pollAttempt();
      } else if (payload.session?.state === "connecting") {
        scheduleSessionPoll();
      }
    } catch (error) {
      setNotice("Could not refresh session status", error.message, "error");
    }
  }, 2500);
}

function setAuthenticated(value) {
  loginButton.hidden = value;
  lockButton.hidden = !value;
  ownerTokenInput.disabled = value;
  pairButton.disabled = !value || !backendReady || busy || sessionPaired || Boolean(activeAttemptId);
  phoneInput.disabled = !value || !backendReady || busy || sessionPaired || Boolean(activeAttemptId);
}

function apiUrl(path) {
  return apiBaseUrl + path;
}

async function request(path, { method = "GET", body = undefined, authenticate = true } = {}) {
  if (!apiBaseUrl) throw new Error("The private backend URL has not been configured yet.");
  const headers = { Accept: "application/json" };
  if (authenticate) {
    if (!ownerToken) throw new Error("Unlock the owner portal first.");
    headers.Authorization = "Bearer " + ownerToken;
  }
  if (body !== undefined) headers["Content-Type"] = "application/json";

  const requestOptions = {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer"
  };
  // Chrome's Local Network Access checks require the local address space to be explicit.
  if (isLoopbackApi) requestOptions.targetAddressSpace = "loopback";
  const response = await fetch(apiUrl(path), requestOptions);
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error("The private backend returned an unreadable response.");
  }
  if (!response.ok) {
    const error = payload?.error;
    throw new Error(typeof error?.message === "string" ? error.message : "The private backend rejected the request.");
  }
  return payload;
}

function showPairingCode(value, visible = Boolean(value)) {
  pairingCode.textContent = value || "REQUESTING";
  challengePanel.hidden = !visible;
  if (value) {
    challengeState.textContent = "WAITING";
  }
}

function showSession(session) {
  if (!session) return;
  sessionPaired = Boolean(session.paired);
  if (session.state === "connected") {
    stopSessionPolling();
    sessionPanel.hidden = false;
    sessionTitle.textContent = "WhatsApp connected";
    sessionDetail.textContent = "Your encrypted authentication session is saved on the private backend.";
    pairButton.disabled = true;
    phoneInput.disabled = true;
    setConnectionStatus("WhatsApp connected", "The private backend reports an active WhatsApp connection.", "connected");
    setNotice("Connection established", "WhatsApp is connected. Your long-lived auth data remains encrypted in Termux private storage.", "success");
    return;
  }
  if (session.paired) {
    sessionPanel.hidden = false;
    const restoring = session.state === "connecting";
    sessionTitle.textContent = restoring ? "Restoring WhatsApp session" : "WhatsApp session saved";
    sessionDetail.textContent = restoring
      ? "The private backend is reconnecting with the encrypted session."
      : "A registered session exists on the private backend but is currently disconnected.";
    pairButton.disabled = true;
    phoneInput.disabled = true;
    setConnectionStatus(
      restoring ? "Restoring WhatsApp connection" : "Session saved, not connected",
      restoring ? "The backend is restoring your existing WhatsApp session." : "A registered session exists on the private backend.",
      "busy"
    );
    if (restoring) scheduleSessionPoll();
    else stopSessionPolling();
    return;
  }
  stopSessionPolling();
  sessionPanel.hidden = true;
  if (ownerToken && backendReady && !busy) {
    pairButton.disabled = false;
    phoneInput.disabled = false;
  }
}

async function pollAttempt() {
  if (!activeAttemptId || !ownerToken) return;
  try {
    const payload = await request("/api/v1/pairing-attempts/" + activeAttemptId);
    const attempt = payload.attempt;
    if (attempt.status === "awaiting_link") {
      showPairingCode(attempt.pairingCode, true);
      challengeState.textContent = "WAITING";
      setConnectionStatus("Waiting for WhatsApp link", "Enter the temporary code in WhatsApp on your phone.", "busy");
      pollTimer = setTimeout(pollAttempt, 2500);
      return;
    }
    if (attempt.status === "connected") {
      activeAttemptId = null;
      stopPolling();
      showPairingCode(null);
      showSession({ state: "connected", paired: true });
      return;
    }
    if (["failed", "cancelled", "expired"].includes(attempt.status)) {
      activeAttemptId = null;
      stopPolling();
      showPairingCode(null);
      busy = false;
      setAuthenticated(Boolean(ownerToken));
      setConnectionStatus("Pairing " + attempt.status, "No active pairing challenge remains. You can safely review the backend status.", "offline");
      setNotice("Pairing " + attempt.status, "The temporary request has ended. Your encrypted auth data was not deleted.", "error");
      return;
    }
    pollTimer = setTimeout(pollAttempt, 2500);
  } catch (error) {
    stopPolling();
    setNotice("Could not refresh pairing status", error.message, "error");
  }
}

async function checkBackend({ userInitiated = false } = {}) {
  if (!apiBaseUrl) {
    backendReady = false;
    setConnectionStatus("Termux backend not configured", "Start the private MUSHII API on this same Android phone.", "offline");
    setNotice("Local backend required", "Open this portal on the Android phone running Termux, then start the local MUSHII Session Portal API.", "info");
    connectLocalButton.hidden = true;
    return;
  }

  // Chrome requires a deliberate user gesture before a public HTTPS page
  // may contact a loopback service on the same device.
  if (isLoopbackApi && !userInitiated) {
    backendReady = false;
    setConnectionStatus("Local connection permission needed", "Connect this browser to the MUSHII API running on this phone.", "offline");
    setNotice("Connect to this phone", "Tap the button below. Chrome may ask permission to access the local device; allow it so this portal can reach Termux.", "info");
    connectLocalButton.hidden = false;
    return;
  }

  try {
    const url = new URL(apiBaseUrl);
    const local = ["localhost", "127.0.0.1"].includes(url.hostname);
    if (url.protocol !== "https:" && !local) throw new Error("The private backend URL must use HTTPS.");
    const payload = await request("/api/v1/health", { authenticate: false });
    backendReady = payload?.pairing?.enabled === true;
    if (!backendReady) throw new Error("The backend is reachable, but WhatsApp pairing is not enabled.");
    setConnectionStatus("Private backend ready", "Owner authentication is available. Unlock the portal to continue.", "online");
    setNotice("Termux backend online", "The local pairing service is reachable. Authenticate with your owner token to begin.", "success");
    connectLocalButton.hidden = true;
  } catch (error) {
    backendReady = false;
    setConnectionStatus("Private backend unavailable", error.message, "offline");
    if (isLoopbackApi) {
      setNotice("Local access unavailable", "Allow Local network or Loopback network access for this site in Chrome's site settings, then tap Connect to this phone again. Also confirm that the Termux API is running.", "error");
      connectLocalButton.hidden = false;
    } else {
      setNotice("Backend unavailable", error.message, "error");
    }
  }
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!backendReady) {
    setNotice("Backend not ready", "The MUSHII Session Portal service must be running in Termux before owner authentication.", "error");
    return;
  }
  const supplied = ownerTokenInput.value.trim();
  if (supplied.length < 32) {
    setNotice("Check owner token", "The owner token must contain at least 32 characters.", "error");
    ownerTokenInput.focus();
    return;
  }

  busy = true;
  loginButton.disabled = true;
  ownerToken = supplied;
  try {
    const payload = await request("/api/v1/session");
    setAuthenticated(true);
    showSession(payload.session);
    if (payload.activeAttempt) {
      activeAttemptId = payload.activeAttempt.id;
      setAuthenticated(true);
      showPairingCode(payload.activeAttempt.pairingCode || null, true);
      challengeState.textContent = payload.activeAttempt.status === "awaiting_link" ? "WAITING" : "STARTING";
      setConnectionStatus("Restored active pairing request", "The private backend still owns this pairing request.", "busy");
      setNotice("Pairing request restored", "The active request was recovered from the private backend. Keep this page open while WhatsApp is linked.", "success");
      pollAttempt();
    } else {
      if (payload.session?.state === "connecting") scheduleSessionPoll();
      setNotice("Owner authenticated", "The token is held only in this page's memory and will be cleared when you lock or reload the page.", "success");
    }
  } catch (error) {
    ownerToken = null;
    setAuthenticated(false);
    setNotice("Authentication failed", error.message, "error");
    ownerTokenInput.focus();
  } finally {
    busy = false;
    loginButton.disabled = false;
    setAuthenticated(Boolean(ownerToken));
  }
});

lockButton.addEventListener("click", () => {
  stopPolling();
  stopSessionPolling();
  activeAttemptId = null;
  ownerToken = null;
  ownerTokenInput.value = "";
  busy = false;
  setAuthenticated(false);
  showPairingCode(null);
  sessionPanel.hidden = true;
  setNotice("Portal locked", "Your owner token has been cleared from this page's memory.", "info");
});

pairForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!ownerToken || !backendReady || busy) return;
  const phoneNumber = phoneInput.value.replace(/\D/g, "");
  if (phoneNumber.length < 8 || phoneNumber.length > 15 || phoneNumber.startsWith("0")) {
    setNotice("Check the phone number", "Enter 8 to 15 digits in international format, including the country code.", "error");
    phoneInput.focus();
    return;
  }

  busy = true;
  pairButton.disabled = true;
  phoneInput.disabled = true;
  setNotice("Requesting pairing code", "The private backend is contacting WhatsApp. Keep this page open.", "info");
  try {
    const payload = await request("/api/v1/pairing-attempts", {
      method: "POST",
      body: { phoneNumber }
    });
    activeAttemptId = payload.attempt.id;
    showPairingCode(payload.attempt.pairingCode);
    challengeState.textContent = "WAITING";
    setConnectionStatus("Waiting for WhatsApp link", "Enter the temporary code in WhatsApp on your phone.", "busy");
    setNotice("Pairing code ready", "Open WhatsApp → Linked devices → Link a device → Link with phone number instead. Enter the code shown here.", "success");
    busy = false;
    pollAttempt();
  } catch (error) {
    setNotice("Pairing could not start", error.message, "error");
    busy = false;
    setAuthenticated(Boolean(ownerToken));
  }
});

cancelButton.addEventListener("click", async () => {
  if (!activeAttemptId || !ownerToken) return;
  cancelButton.disabled = true;
  try {
    await request("/api/v1/pairing-attempts/" + activeAttemptId, { method: "DELETE" });
    activeAttemptId = null;
    stopPolling();
    stopSessionPolling();
    showPairingCode(null);
    busy = false;
    setAuthenticated(Boolean(ownerToken));
    setNotice("Pairing cancelled", "The socket was closed. The encrypted auth vault was preserved on the backend.", "info");
    setConnectionStatus("Pairing cancelled", "You can start another owner-approved pairing attempt.", "offline");
  } catch (error) {
    setNotice("Could not cancel pairing", error.message, "error");
  } finally {
    cancelButton.disabled = false;
  }
});

connectLocalButton.addEventListener("click", async () => {
  connectLocalButton.disabled = true;
  connectLocalButton.textContent = "Connecting…";
  try {
    await checkBackend({ userInitiated: true });
  } finally {
    connectLocalButton.disabled = false;
    connectLocalButton.textContent = "Connect to this phone";
  }
});

checkBackend();
