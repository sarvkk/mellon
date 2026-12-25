import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { HttpProviderConfig, HttpProviderId } from "@/lib/llm/providers/types";
import { DEFAULT_HTTP_PROVIDERS } from "@/lib/llm/providers/config";
import { logWarn } from "@/lib/logger";

const KEYCHAIN_SERVICE = "mellon";
const PROVIDER_ACCOUNTS: Record<HttpProviderId, string> = {
  local: "provider_api_key_local",
  api: "provider_api_key_api",
};

export type SecretBackend = "os-keychain" | "encrypted-file";

function secretsDir(): string {
  return (
    process.env.MELLON_SECRETS_DIR?.trim() ||
    path.join(os.homedir(), ".mellon")
  );
}

function encryptedStorePath(): string {
  return path.join(secretsDir(), "secrets.enc");
}

function masterKeyPath(): string {
  return path.join(secretsDir(), "master.key");
}

function getMasterKey(): Buffer {
  const dir = secretsDir();
  fs.mkdirSync(dir, { recursive: true });
  const file = masterKeyPath();
  if (fs.existsSync(file)) {
    const existing = fs.readFileSync(file);
    if (existing.length === 32) return existing;
    throw new Error(
      `Corrupt master key at ${file} (${existing.length} bytes; expected 32). Refusing to overwrite existing encrypted secrets.`,
    );
  }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(file, key, { mode: 0o600, flag: "wx" });
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    // ignore platform chmod errors
  }
  return key;
}

function readEncryptedStore(): Record<string, string> {
  try {
    const raw = fs.readFileSync(encryptedStorePath(), "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, string>;
    }
  } catch {
    // missing or corrupt store
  }
  return {};
}

function writeEncryptedStore(store: Record<string, string>): void {
  const dir = secretsDir();
  fs.mkdirSync(dir, { recursive: true });
  const file = encryptedStorePath();
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), { mode: 0o600 });
  try {
    fs.chmodSync(tmp, 0o600);
  } catch {
    // ignore
  }
  fs.renameSync(tmp, file);
}

function encryptValue(plaintext: string): string {
  const key = getMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64")}.${tag.toString("base64")}.${ciphertext.toString("base64")}`;
}

function decryptValue(encoded: string): string | null {
  try {
    const [ivB64, tagB64, dataB64] = encoded.split(".");
    if (!ivB64 || !tagB64 || dataB64 === undefined) return null;
    const key = getMasterKey();
    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      key,
      Buffer.from(ivB64, "base64"),
    );
    decipher.setAuthTag(Buffer.from(tagB64, "base64"));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(dataB64, "base64")),
      decipher.final(),
    ]);
    return plain.toString("utf8");
  } catch {
    return null;
  }
}

function commandOnPath(command: string): boolean {
  const pathEnv = process.env.PATH || "";
  const exts = process.platform === "win32" ? [".exe", ".cmd", ".bat", ""] : [""];
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      try {
        if (fs.existsSync(path.join(dir, command + ext))) return true;
      } catch {
        // ignore
      }
    }
  }
  return false;
}

function keychainCommandAvailable(): boolean {
  const mode = (process.env.MELLON_SECRET_BACKEND || "").toLowerCase();
  if (mode === "file") return false;
  if (mode === "keychain") return true;
  if (process.platform === "darwin") return commandOnPath("security");
  if (process.platform === "linux") return commandOnPath("secret-tool");
  return false;
}

function runKeychain(args: string[], input?: string): { ok: boolean; stdout: string; notFound: boolean } {
  try {
    const stdout = execFileSync(args[0], args.slice(1), {
      input: input ?? "",
      encoding: "utf8",
      timeout: 2500,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    return { ok: true, stdout: stdout.trim(), notFound: false };
  } catch (err) {
    const status = (err as { status?: number }).status;
    const stderr = String((err as { stderr?: unknown }).stderr ?? "");
    const notFound =
      status === 1 ||
      status === 44 ||
      /not found|could not be found|no such secret/i.test(stderr);
    return { ok: false, stdout: "", notFound };
  }
}

function keychainGet(account: string): string | null {
  if (!keychainCommandAvailable()) return null;
  if (process.platform === "darwin") {
    const res = runKeychain(["security", "find-generic-password", "-s", KEYCHAIN_SERVICE, "-a", account, "-w"]);
    return res.ok && res.stdout ? res.stdout : null;
  }
  if (process.platform === "linux") {
    const res = runKeychain(["secret-tool", "lookup", "service", KEYCHAIN_SERVICE, "account", account]);
    return res.ok && res.stdout ? res.stdout : null;
  }
  return null;
}

function keychainSet(account: string, value: string): boolean {
  if (!keychainCommandAvailable()) return false;
  if (process.platform === "darwin") {
    // Pass via `security -i` stdin so the secret never appears in argv / `ps`.
    const quote = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
    const script = `add-generic-password -U -s ${quote(KEYCHAIN_SERVICE)} -a ${quote(account)} -w ${quote(value)}\n`;
    const res = runKeychain(["security", "-i"], script);
    return res.ok;
  }
  if (process.platform === "linux") {
    // secret-tool reads the secret from stdin (`--password` is not portable).
    const res = runKeychain(
      ["secret-tool", "store", "--label", `Mellon ${account}`, "service", KEYCHAIN_SERVICE, "account", account],
      value,
    );
    return res.ok;
  }
  return false;
}

function keychainDelete(account: string): boolean {
  if (!keychainCommandAvailable()) return false;
  if (process.platform === "darwin") {
    const res = runKeychain(["security", "delete-generic-password", "-s", KEYCHAIN_SERVICE, "-a", account]);
    return res.ok || res.notFound;
  }
  if (process.platform === "linux") {
    const res = runKeychain(["secret-tool", "clear", "service", KEYCHAIN_SERVICE, "account", account]);
    return res.ok || res.notFound;
  }
  return false;
}

function fileGet(account: string): string | null {
  const store = readEncryptedStore();
  const encoded = store[account];
  if (!encoded) return null;
  return decryptValue(encoded);
}

function fileSet(account: string, value: string): void {
  const store = readEncryptedStore();
  store[account] = encryptValue(value);
  writeEncryptedStore(store);
}

function fileDelete(account: string): void {
  const store = readEncryptedStore();
  if (!(account in store)) return;
  delete store[account];
  writeEncryptedStore(store);
}

export function getSecretBackend(): SecretBackend {
  if (!keychainCommandAvailable()) return "encrypted-file";
  // On Linux secret-tool may exist without a reachable keyring daemon; probe once.
  if (process.platform === "linux" && process.env.MELLON_SECRET_BACKEND !== "keychain") {
    const res = runKeychain(["secret-tool", "lookup", "service", KEYCHAIN_SERVICE, "account", "__probe__"]);
    if (!res.ok && !res.notFound) return "encrypted-file";
  }
  return "os-keychain";
}

export function getSecret(account: string): string | null {
  if (getSecretBackend() === "os-keychain") {
    const value = keychainGet(account);
    if (value) return value;
  }
  return fileGet(account);
}

export function setSecret(account: string, value: string): SecretBackend {
  if (!value) {
    deleteSecret(account);
    return getSecretBackend();
  }
  if (getSecretBackend() === "os-keychain") {
    if (keychainSet(account, value)) return "os-keychain";
    logWarn("secrets", "OS keychain store failed; falling back to encrypted file", { account });
  }
  fileSet(account, value);
  return "encrypted-file";
}

export function deleteSecret(account: string): void {
  if (keychainCommandAvailable()) keychainDelete(account);
  fileDelete(account);
}

export function secretAccountForProvider(providerId: HttpProviderId): string {
  return PROVIDER_ACCOUNTS[providerId];
}

export function getProviderApiKey(providerId: HttpProviderId): string {
  return getSecret(secretAccountForProvider(providerId)) || "";
}

export function providerKeyConfigured(providerId: HttpProviderId): boolean {
  return Boolean(getProviderApiKey(providerId));
}

export function setProviderApiKey(providerId: HttpProviderId, apiKey: string): boolean {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    deleteSecret(secretAccountForProvider(providerId));
    return false;
  }
  setSecret(secretAccountForProvider(providerId), trimmed);
  return true;
}

/** Server-side config hydration: client never needs to persist or resend keys. */
export function hydrateProviderConfig(
  providerId: HttpProviderId,
  config?: HttpProviderConfig,
): HttpProviderConfig {
  const merged: HttpProviderConfig = Object.assign({}, DEFAULT_HTTP_PROVIDERS[providerId], config);
  if (merged.apiKey?.trim()) return merged;
  const stored = getProviderApiKey(providerId);
  return stored ? { ...merged, apiKey: stored } : merged;
}
