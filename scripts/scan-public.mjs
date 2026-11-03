// Leak check for the LivingProof homepage repository (template; not active in this repository).
// Stops publishing if the repository holds any file outside the allowlist, any internal name,
// any secret-shaped string, any e-mail other than the public contact, or image metadata.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const ALLOWED = [
  /^index\.html$/,
  /^README\.md$/,
  /^img\/[a-z0-9-]+\.jpg$/,
  /^\.github\/workflows\/publish\.yml$/,
  /^scripts\/(verify-approval|scan-public|cloudflare-pages)\.mjs$/,
];
const PUBLIC_EMAIL = "livingproof.aiteam@gmail.com";
const MAX_FILE_BYTES = 5 * 1024 * 1024;

// Names that only exist inside the company's private systems. Checked in the page and README.
const INTERNAL = [
  /jarvis/i, /\bD1\b/, /\bR2\b/, /workers\.dev/i, /livingproof-kai-liv/i, /issuecomment/i,
  /issues\/\d+/i, /#(?:339|340|302)\b/, /CLOUDFLARE_/, /\bPOC_[A-Z_]+/, /openai/i, /office-v16/i,
  /toshi-ray/i, /\bgpt-\d/i, /claude\.ai\/(?:code|artifact)/i, /\bwrangler\b/i, /account[_ ]?id/i,
];
// Secret-shaped strings. Checked in every text file, including the gate scripts.
const SECRET = [
  /\bgh[pousr]_[A-Za-z0-9]{20,}/, /github_pat_[A-Za-z0-9_]{20,}/, /\bsk-[A-Za-z0-9_-]{20,}/,
  /\bAKIA[0-9A-Z]{16}\b/, /\bxox[abprs]-[A-Za-z0-9-]{10,}/, new RegExp("-{5}BEGIN [A-Z ]*PRIVATE KEY-{5}"),
];
// Cloudflare API token shape: 40 characters of letters, digits, "_" or "-". A lowercase-hex git
// commit SHA (used to pin tools) has the same length and is allowed.
const TOKEN40 = /(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{40}(?![A-Za-z0-9_-])/g;
const isGitSha = (s) => /^[0-9a-f]{40}$/.test(s);
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

function walk(dir, root = dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === ".git") continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, root, out);
    else out.push(relative(root, full).split(sep).join("/"));
  }
  return out;
}

// JPEG segments APP1 (Exif / XMP) can carry camera, location or editing data.
function jpegMetadata(buf) {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return "not a JPEG";
  let i = 2;
  while (i + 4 <= buf.length && buf[i] === 0xff) {
    const m = buf[i + 1];
    if (m === 0xda) return null;                    // image data starts
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) { i += 2; continue; }
    const len = buf.readUInt16BE(i + 2);
    if (m === 0xe1) return "Exif/XMP metadata";
    i += 2 + len;
  }
  return null;
}

export function scanPublic(root) {
  const violations = [];
  for (const file of walk(root)) {
    if (!ALLOWED.some((re) => re.test(file))) { violations.push(`${file}: not on the allowlist`); continue; }
    const buf = readFileSync(join(root, file));
    if (buf.length > MAX_FILE_BYTES) violations.push(`${file}: larger than 5 MB`);
    if (file.endsWith(".jpg")) {
      const meta = jpegMetadata(buf);
      if (meta) violations.push(`${file}: ${meta}`);
      continue;
    }
    const text = buf.toString("utf8");
    for (const re of SECRET) if (re.test(text)) violations.push(`${file}: secret-shaped string (${re.source.slice(0, 24)}…)`);
    if ((text.match(TOKEN40) || []).some((s) => !isGitSha(s))) violations.push(`${file}: secret-shaped string (40-character token)`);
    for (const m of text.match(EMAIL) || []) if (m !== PUBLIC_EMAIL) violations.push(`${file}: e-mail address other than the public contact`);
    if (file === "index.html" || file === "README.md") {
      for (const re of INTERNAL) if (re.test(text)) violations.push(`${file}: internal name (${re.source})`);
    }
  }
  if (!walk(root).includes("index.html")) violations.push("index.html is missing");
  return { ok: violations.length === 0, violations };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const root = process.argv[2] || ".";
  const { ok, violations } = scanPublic(root);
  if (!ok) { console.error("leak check failed:\n- " + violations.join("\n- ")); process.exit(1); }
  console.log("leak check passed");
}
