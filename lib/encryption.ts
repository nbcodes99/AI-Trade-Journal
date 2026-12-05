import crypto from "crypto";

const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY;
const ALGORITHM = "aes-256-gcm";

if (!ENCRYPTION_KEY) {
  throw new Error("ENCRYPTION_KEY environment variable is not set");
}

const key = Buffer.from(ENCRYPTION_KEY, "hex");

if (key.length !== 32) {
  throw new Error("ENCRYPTION_KEY must be 32 bytes (64 hex characters)");
}

export function encrypt(plaintext: string): string {
  try {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv(ALGORITHM, key, iv);

    let encrypted = cipher.update(plaintext, "utf8", "hex");
    encrypted += cipher.final("hex");

    const authTag = cipher.getAuthTag();

    const combined = iv.toString("hex") + authTag.toString("hex") + encrypted;

    return combined;
  } catch (error) {
    throw new Error(`Encryption failed: ${error}`);
  }
}

export function decrypt(ciphertext: string): string {
  try {
    const iv = Buffer.from(ciphertext.slice(0, 24), "hex");
    const authTag = Buffer.from(ciphertext.slice(24, 56), "hex");
    const encrypted = ciphertext.slice(56);

    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);

    let decrypted = decipher.update(encrypted, "hex", "utf8");
    decrypted += decipher.final("utf8");

    return decrypted;
  } catch (error) {
    throw new Error(`Decryption failed: ${error}`);
  }
}
