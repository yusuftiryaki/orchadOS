// The generated password of a robot's account (Edge Function robot-account).
// The robot reads it from robot.env; nobody types it. Letters and digits only,
// so the file needs no quoting.

export const PASSWORD_ALPHABET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
export const PASSWORD_LENGTH = 32;

type Fill = (buf: Uint8Array) => Uint8Array;
const cryptoFill: Fill = (buf) => crypto.getRandomValues(buf);

// A hosted project's password rule may ask for lower case, upper case and
// digits: every password has all three.
const CLASSES = [/[a-z]/, /[A-Z]/, /[0-9]/];

function draw(fill: Fill): string {
  // Rejection sampling keeps every character equally likely.
  const limit = 256 - (256 % PASSWORD_ALPHABET.length);
  let out = "";
  while (out.length < PASSWORD_LENGTH) {
    for (const byte of fill(new Uint8Array(64))) {
      if (byte < limit && out.length < PASSWORD_LENGTH) {
        out += PASSWORD_ALPHABET[byte % PASSWORD_ALPHABET.length];
      }
    }
  }
  return out;
}

// `fill` is the random source (crypto.getRandomValues; tests pass their own).
// A draw that lacks a class is dropped whole (about 1 in 250): the result is
// uniform over the passwords that have all three, with no fixed positions.
export function randomPassword(fill: Fill = cryptoFill): string {
  for (;;) {
    const p = draw(fill);
    if (CLASSES.every((re) => re.test(p))) return p;
  }
}
