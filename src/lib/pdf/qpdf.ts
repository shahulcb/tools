/** Wraps qpdf, which handles PDF encryption and optimisation, running in a worker on this device. */

interface QpdfResult {
  code: number;
  stderr: string;
  output: Uint8Array | null;
}

let worker: Worker | null = null;
let nextId = 0;
const pending = new Map<number, (result: QpdfResult) => void>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker("/workers/qpdf-worker.js");
  worker.onmessage = (event: MessageEvent<QpdfResult & { id: number }>) => {
    const { id, ...result } = event.data;
    pending.get(id)?.(result);
    pending.delete(id);
  };
  worker.onerror = () => {
    for (const resolve of pending.values()) resolve({ code: -1, stderr: "qpdf failed to start", output: null });
    pending.clear();
    worker = null;
  };
  return worker;
}

function run(args: string[], inputs: Record<string, Uint8Array>, output?: string): Promise<QpdfResult> {
  const id = nextId++;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    // Copies, so callers keep their own bytes.
    const copies = Object.fromEntries(Object.entries(inputs).map(([path, bytes]) => [path, bytes.slice()]));
    getWorker().postMessage({ id, args, inputs: copies, output });
  });
}

/** qpdf exits with 0 on success and 3 on success with warnings. */
const succeeded = (code: number) => code === 0 || code === 3;

export class WrongPasswordError extends Error {}
export class PdfToolError extends Error {}

export type EncryptionState = "none" | "needs-password" | "restrictions-only";

/**
 * Whether the file declares encryption. Encrypted PDFs name an /Encrypt dictionary in their trailer,
 * which stays readable even when the rest is encrypted or compressed.
 */
function declaresEncryption(bytes: Uint8Array): boolean {
  const text = new TextDecoder("latin1").decode(bytes);
  return text.includes("/Encrypt");
}

export async function encryptionState(bytes: Uint8Array): Promise<EncryptionState> {
  if (!declaresEncryption(bytes)) return "none";
  // qpdf can't report anything about a file it can't open, so try opening it without a password.
  // Success means only restrictions are set. Failure on an encrypted file means a password is needed.
  const attempt = await run(["--password=", "--decrypt", "/in.pdf", "/out.pdf"], { "/in.pdf": bytes });
  return succeeded(attempt.code) ? "restrictions-only" : "needs-password";
}

/** Removes encryption. Throws WrongPasswordError when the password doesn't open the file. */
export async function decryptPdf(bytes: Uint8Array, password: string): Promise<Uint8Array> {
  const result = await run(["--password=" + password, "--decrypt", "/in.pdf", "/out.pdf"], { "/in.pdf": bytes }, "/out.pdf");
  if (succeeded(result.code) && result.output) return result.output;
  // This qpdf build doesn't pass on its error text, so a failure on an encrypted file is taken as a wrong password.
  if (declaresEncryption(bytes)) throw new WrongPasswordError();
  throw new PdfToolError(result.stderr);
}

export interface Permissions {
  print: boolean;
  copy: boolean;
  modify: boolean;
}

/** Encrypts with AES-256. Restrictions are enforced by the owner password, which only this tool sees. */
export async function encryptPdf(
  bytes: Uint8Array,
  userPassword: string,
  permissions: Permissions,
): Promise<Uint8Array> {
  const ownerPassword = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, "0")).join("");
  const result = await run(
    [
      "/in.pdf",
      "--encrypt",
      "--user-password=" + userPassword,
      "--owner-password=" + ownerPassword,
      "--bits=256",
      "--print=" + (permissions.print ? "full" : "none"),
      "--extract=" + (permissions.copy ? "y" : "n"),
      "--modify=" + (permissions.modify ? "all" : "none"),
      "--",
      "/out.pdf",
    ],
    { "/in.pdf": bytes },
    "/out.pdf",
  );
  if (!succeeded(result.code) || !result.output) throw new PdfToolError(result.stderr);
  return result.output;
}

/** Repacks a PDF with maximum lossless compression. Returns the original if that isn't smaller. */
export async function optimisePdf(bytes: Uint8Array): Promise<Uint8Array> {
  const result = await run(
    ["/in.pdf", "--object-streams=generate", "--compress-streams=y", "--recompress-flate", "--compression-level=9", "/out.pdf"],
    { "/in.pdf": bytes },
    "/out.pdf",
  );
  if (!succeeded(result.code) || !result.output) return bytes;
  return result.output.length < bytes.length ? result.output : bytes;
}

/** Rewrites a damaged PDF, which fixes many files other tools refuse to open. */
export async function repairPdf(bytes: Uint8Array): Promise<Uint8Array | null> {
  const result = await run(["/in.pdf", "/out.pdf"], { "/in.pdf": bytes }, "/out.pdf");
  return succeeded(result.code) ? result.output : null;
}
