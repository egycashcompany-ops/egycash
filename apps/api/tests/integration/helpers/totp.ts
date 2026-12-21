// A TOTP code for a test to send, made so that it is still the current code when the server reads it.
//
// The server takes a code only within its own 30-second step (otplib's default window of 0, as
// docs/12-planning/offline-mode-design.md §3.3 records). A test that makes a code and then sends it
// races that clock: the request runs the password check (argon2) and the rest of the route before
// the code is read, so a code made in the last moments of its step reaches the server in the next
// one and is refused (401 AUTH_TOTP_INVALID). That is how CI on main failed after #931.
//
// So a code is made only while its step has MARGIN_SECONDS left, far more than any request here
// takes; in the last seconds of a step this waits for the next one. Nothing is retried: the code
// sent is the first one made.
import { authenticator } from 'otplib';

const MARGIN_SECONDS = 5;

export const freshCode = async (secret: string): Promise<string> => {
  while (authenticator.timeRemaining() < MARGIN_SECONDS) {
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return authenticator.generate(secret);
};
