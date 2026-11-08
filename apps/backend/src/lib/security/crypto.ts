import { createHash, randomBytes } from "node:crypto";
import { bytesToBase62 } from "@andesine/contracts/primitives";

const generateSalt = (): string => {
  return randomBytes(16).toString("hex");
};
const hashKey = (raw: string, salt?: string): string => {
  return createHash("sha256")
    .update(`${salt || ""}${raw}`)
    .digest("hex");
};
const generateKeyValue = (): { raw: string; prefix: string } => {
  const raw = `adn_${bytesToBase62(randomBytes(32))}`;
  const prefix = raw.slice(0, 12);

  return { raw, prefix };
};
export { generateSalt, hashKey, generateKeyValue };
