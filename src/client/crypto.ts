import { ENC_PREFIX } from "../utils";
import { base64UrlToBytes, bytesToBase64Url } from "./shared";

// AES-256-GCM with a random 96-bit IV prefixed to the ciphertext.
export async function encryptText(
  text: string,
): Promise<{ payload: string; key: string }> {
  const key = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(text),
  );
  const combined = new Uint8Array(iv.length + ciphertext.byteLength);
  combined.set(iv, 0);
  combined.set(new Uint8Array(ciphertext), iv.length);
  const rawKey = await crypto.subtle.exportKey("raw", key);
  return {
    payload: `${ENC_PREFIX}${bytesToBase64Url(combined)}`,
    key: bytesToBase64Url(new Uint8Array(rawKey)),
  };
}

export async function decryptText(
  payload: string,
  secretKey: string,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    base64UrlToBytes(secretKey),
    { name: "AES-GCM" },
    false,
    ["decrypt"],
  );
  const combined = base64UrlToBytes(payload.slice(ENC_PREFIX.length));
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: combined.slice(0, 12) },
    key,
    combined.slice(12),
  );
  return new TextDecoder().decode(plaintext);
}
