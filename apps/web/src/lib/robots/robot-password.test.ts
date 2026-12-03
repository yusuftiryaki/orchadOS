import { describe, expect, it } from "vitest";
import {
  PASSWORD_ALPHABET,
  PASSWORD_LENGTH,
  randomPassword,
} from "../../../../../supabase/functions/_shared/robot-password";

// The robot's generated password (Edge Function robot-account): a hosted
// project may require lower case, upper case and digits, so every password
// has all three.
const CLASSES = [/[a-z]/, /[A-Z]/, /[0-9]/];

describe("randomPassword", () => {
  it("is 32 letters and digits", () => {
    const p = randomPassword();
    expect(p).toHaveLength(PASSWORD_LENGTH);
    expect([...p].every((c) => PASSWORD_ALPHABET.includes(c))).toBe(true);
  });

  it("always has a lower case letter, an upper case letter and a digit", () => {
    for (let i = 0; i < 2000; i++) {
      const p = randomPassword();
      for (const re of CLASSES) expect(p).toMatch(re);
    }
  });

  it("draws again when a draw lacks a class", () => {
    // The first 64 bytes are all 0 ("a" 64 times), then the real source.
    let calls = 0;
    const p = randomPassword((buf) => (calls++ === 0 ? buf.fill(0) : crypto.getRandomValues(buf)));
    expect(calls).toBeGreaterThan(1);
    expect(p).not.toBe("a".repeat(PASSWORD_LENGTH));
    for (const re of CLASSES) expect(p).toMatch(re);
  });
});
