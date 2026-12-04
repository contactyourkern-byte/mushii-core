const form = document.querySelector("#pair-form");
const phoneInput = document.querySelector("#phone-number");
const message = document.querySelector("#portal-message");

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const digits = phoneInput.value.replace(/\\D/g, "");

  if (digits.length < 8 || digits.length > 15) {
    message.innerHTML = '<span class="notice-mark">!</span><p><strong>Check the phone number</strong><br>Enter a valid international number with its country code. Nothing has been sent.</p>';
    phoneInput.focus();
    return;
  }

  // The public Pages frontend intentionally has no pairing API connected yet.
  // Never send, persist, or log authentication credentials from this page.
  message.innerHTML = '<span class="notice-mark">i</span><p><strong>Pairing service is not connected</strong><br>Your number has not been sent or stored. The private MUSHII backend must be implemented and owner-authenticated before pairing can begin.</p>';
});
