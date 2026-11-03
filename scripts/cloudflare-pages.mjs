// Cloudflare Pages helper for the homepage publish job (template; not active in this repository).
// Runs only inside the Environment-protected publish job. Prints no account id, URL or API body.
//   ensure-project            create the Pages project as a direct-upload project if it is missing;
//                             refuse a project that is connected to a Git repository
//   list-deployments <out>    write [{commit_hash, commit_message}] for every deployment
import { writeFileSync } from "node:fs";

const API = "https://api.cloudflare.com/client/v4";
const PER_PAGE = 25;
const MAX_PAGES = 40;

export async function cf(fetchImpl, { token, accountId }, path, init = {}) {
  const res = await fetchImpl(`${API}/accounts/${accountId}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  let body = null;
  try { body = await res.json(); } catch { /* non-JSON */ }
  return { status: res.status, body };
}

export async function ensureProject(fetchImpl, auth, project) {
  const got = await cf(fetchImpl, auth, `/pages/projects/${project}`);
  if (got.status === 200 && got.body?.success) {
    if (got.body.result?.source) return { ok: false, reason: "the Pages project is connected to Git; Git auto-deploy is not allowed" };
    return { ok: true, created: false };
  }
  const notFound = got.status === 404 || (got.body?.errors || []).some((e) => e.code === 8000007);
  if (!notFound) return { ok: false, reason: `could not read the Pages project (HTTP ${got.status})` };
  const made = await cf(fetchImpl, auth, "/pages/projects", {
    method: "POST",
    body: JSON.stringify({ name: project, production_branch: "main" }),
  });
  if (!(made.status === 200 && made.body?.success)) return { ok: false, reason: `could not create the Pages project (HTTP ${made.status})` };
  if (made.body.result?.source) return { ok: false, reason: "the new Pages project unexpectedly has a Git source" };
  return { ok: true, created: true };
}

export async function listDeployments(fetchImpl, auth, project) {
  const out = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const r = await cf(fetchImpl, auth, `/pages/projects/${project}/deployments?page=${page}&per_page=${PER_PAGE}`);
    if (!(r.status === 200 && r.body?.success && Array.isArray(r.body.result))) {
      return { ok: false, reason: `could not list deployments (HTTP ${r.status})` };
    }
    for (const d of r.body.result) {
      const meta = d?.deployment_trigger?.metadata || {};
      out.push({ commit_hash: String(meta.commit_hash || ""), commit_message: String(meta.commit_message || "") });
    }
    if (r.body.result.length < PER_PAGE) return { ok: true, deployments: out };
  }
  return { ok: false, reason: `more than ${MAX_PAGES * PER_PAGE} deployments; refusing to guess` };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [cmd, outPath] = process.argv.slice(2);
  const project = process.env.PAGES_PROJECT;
  const auth = { token: process.env.CLOUDFLARE_API_TOKEN, accountId: process.env.CLOUDFLARE_ACCOUNT_ID };
  if (!auth.token || !auth.accountId || !project) { console.error("missing token, account id or project name"); process.exit(1); }
  let r;
  if (cmd === "ensure-project") r = await ensureProject(fetch, auth, project);
  else if (cmd === "list-deployments" && outPath) {
    r = await listDeployments(fetch, auth, project);
    if (r.ok) writeFileSync(outPath, JSON.stringify(r.deployments));
  } else { console.error("usage: cloudflare-pages.mjs ensure-project | list-deployments <out.json>"); process.exit(2); }
  if (!r.ok) { console.error(`stopped: ${r.reason}`); process.exit(1); }
  console.log(cmd === "ensure-project" ? (r.created ? "Pages project created (direct upload)" : "Pages project ok (direct upload)") : `deployments read: ${r.deployments.length}`);
}
