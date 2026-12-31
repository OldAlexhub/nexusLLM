import {
  generateKeyPairSync,
  createPrivateKey,
  createPublicKey,
  sign,
} from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const publicFile = new URL("update-key.pem", import.meta.url);
const dir = join(process.env.LOCALAPPDATA, "Nexus Release Signing");
const keyFile = join(dir, "desktop-key.dpapi");
function protect(bytes, mode) {
  const cmd =
    "Add-Type -AssemblyName System.Security; $inputBytes = [Convert]::FromBase64String([Console]::In.ReadToEnd()); [Console]::Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::" +
    mode +
    "($inputBytes,$null,'CurrentUser')))";
  const result = execFileSync(
    join(
      process.env.SystemRoot,
      "System32",
      "WindowsPowerShell",
      "v1.0",
      "powershell.exe",
    ),
    ["-NoProfile", "-NonInteractive", "-Command", cmd],
    { input: bytes.toString("base64"), windowsHide: true },
  );
  return Buffer.from(result.toString(), "base64");
}
if (
  process.argv[1] === fileURLToPath(import.meta.url) &&
  process.argv.includes("--init")
) {
  if (existsSync(publicFile) || existsSync(keyFile))
    throw Error(
      "A release key already exists. Keep the original signing identity.",
    );
  const pair = generateKeyPairSync("ed25519");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    keyFile,
    protect(
      pair.privateKey.export({ type: "pkcs8", format: "der" }),
      "Protect",
    ),
    { flag: "wx" },
  );
  writeFileSync(
    publicFile,
    pair.publicKey.export({ type: "spki", format: "pem" }),
    { flag: "wx" },
  );
}
export function signRelease(data) {
  const key = createPrivateKey({
    key: protect(readFileSync(keyFile), "Unprotect"),
    format: "der",
    type: "pkcs8",
  });
  if (!createPublicKey(key).equals(createPublicKey(readFileSync(publicFile))))
    throw Error(
      "Release signing identity does not match the embedded public key.",
    );
  return sign(null, data, key).toString("base64");
}
