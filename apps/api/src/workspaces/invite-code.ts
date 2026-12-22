import { createHash, randomBytes } from "node:crypto";

const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function generateCode() {
  let value = BigInt("0x" + randomBytes(16).toString("hex")) << 2n;
  let code = "";
  for (let i = 0; i < 26; i++) {
    code = alphabet.charAt(Number(value & 31n)) + code;
    value >>= 5n;
  }
  return code;
}
export function digestCode(code: string) {
  return createHash("sha256").update(code, "ascii").digest("hex");
}
