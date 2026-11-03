// Publish gate for the LivingProof homepage repository (template; not active in this repository).
//
// What this proves: that an approval line naming THIS commit SHA and THIS workflow digest exists,
// has not been used before, and that this run is the first attempt.
// What this does NOT prove: who wrote the approval. BOSS and Claude Code share one GitHub account,
// so neither the comment author nor the posting route (performed_via_github_app) authenticates BOSS.
// Comments posted through an app are skipped only to stop an app (Claude, ChatGPT) from approving
// by mistake; that filter is not an identity check.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export const PROJECT = "livingproof";
const HEX40 = /^[0-9a-f]{40}$/;
const HEX64 = /^[0-9a-f]{64}$/;

export function approvalLine(sha, workflowDigest) {
  return `APPROVE_HOMEPAGE_PUBLISH SOURCE ${sha} WORKFLOW ${workflowDigest} PROJECT ${PROJECT} CONFIRM PUBLISH_HOMEPAGE_ONCE`;
}

// SHA-256 over the publish workflow and every gate script, in a fixed order, so that any change
// to how publishing works changes the digest and needs a new approval.
export function workflowDigest(repoRoot) {
  const files = [".github/workflows/publish.yml",
    ...readdirSync(join(repoRoot, "scripts")).filter((f) => f.endsWith(".mjs")).sort().map((f) => `scripts/${f}`)];
  const h = createHash("sha256");
  for (const f of files) {
    h.update(`${f}\n`);
    h.update(readFileSync(join(repoRoot, f)));
    h.update("\n");
  }
  return h.digest("hex");
}

/**
 * @param {object} p
 * @param {string} p.owner            repository owner login
 * @param {string} p.sha              commit being published (github.sha)
 * @param {string} p.digest           workflowDigest() of the checked-out commit
 * @param {string|number} p.runAttempt github.run_attempt
 * @param {Array} p.comments          approval-issue comments from the GitHub API
 * @param {Iterable<string>} [p.usedApprovalIds] approval comment ids already consumed by earlier deployments
 * @param {Iterable<string>} [p.deployedShas]    commit SHAs already deployed
 */
export function verifyApproval({ owner, sha, digest, runAttempt, comments, usedApprovalIds = [], deployedShas = [] }) {
  const deny = (reason) => ({ ok: false, reason });
  if (String(runAttempt) !== "1") return deny("re-run refused: run_attempt must be 1");
  if (!HEX40.test(sha || "")) return deny("commit SHA is not a full 40-character SHA");
  if (!HEX64.test(digest || "")) return deny("workflow digest is not a 64-character SHA-256");
  if (!Array.isArray(comments)) return deny("approval comments could not be read");
  if (new Set(deployedShas).has(sha)) return deny("this commit was already published");

  const line = approvalLine(sha, digest);
  const matches = comments.filter((c) =>
    c && c.user && c.user.login === owner &&
    c.performed_via_github_app == null &&
    String(c.body || "").split(/\r?\n/).some((l) => l.trim() === line));
  if (matches.length === 0) return deny("no approval line for this commit and workflow");
  if (matches.length > 1) return deny("more than one approval line for this commit; ask BOSS to leave exactly one");

  const id = String(matches[0].id);
  if (new Set([...usedApprovalIds].map(String)).has(id)) return deny("this approval was already used");
  return { ok: true, approvalId: id, line };
}

// CLI: node scripts/verify-approval.mjs <comments.json> [deployments.json]
// deployments.json: [{ "commit_hash": "...", "commit_message": "approval-comment:<id> ..." }, ...]
if (import.meta.url === `file://${process.argv[1]}`) {
  const [commentsPath, deploymentsPath] = process.argv.slice(2);
  const deployments = deploymentsPath ? JSON.parse(readFileSync(deploymentsPath, "utf8")) : [];
  const used = deployments.flatMap((d) => (String(d.commit_message || "").match(/approval-comment:(\d+)/) || []).slice(1));
  const result = verifyApproval({
    owner: process.env.GITHUB_REPOSITORY_OWNER,
    sha: process.env.GITHUB_SHA,
    digest: workflowDigest(process.cwd()),
    runAttempt: process.env.GITHUB_RUN_ATTEMPT,
    comments: JSON.parse(readFileSync(commentsPath, "utf8")),
    usedApprovalIds: used,
    deployedShas: deployments.map((d) => d.commit_hash),
  });
  if (!result.ok) { console.error(`publish refused: ${result.reason}`); process.exit(1); }
  console.log(`approval ok: comment ${result.approvalId}`);
  if (process.env.GITHUB_OUTPUT) {
    const { appendFileSync } = await import("node:fs");
    appendFileSync(process.env.GITHUB_OUTPUT, `approval_id=${result.approvalId}\n`);
  }
}
