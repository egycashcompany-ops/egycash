// TOTP codes for specs that send one over HTTP.
//
// A code is good only in the 30-second step it was made in: the server checks it with no window
// either side (otplib's default, which ECMS keeps). A spec that makes a code and then sends it can
// meet the step turning on the way — an HTTP round trip, and at a step-up the argon2 password check
// that runs before the code is read — and the right code is refused. So a code is made only once
// enough of its step is left.
import { authenticator } from 'otplib';

/** What a code's step must still have left when it is made, in seconds. */
const MARGIN_SECONDS = 5;

/**
 * A code that will not expire on its way: made at once when at least five seconds of the current
 * step are left, otherwise as soon as the next step begins (a wait of five seconds at most).
 */
export const freshCode = async (secret: string): Promise<string> => {
  while (authenticator.timeRemaining() < MARGIN_SECONDS) {
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return authenticator.generate(secret);
};
