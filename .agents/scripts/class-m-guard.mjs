#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLASS_M_ROOT = path.resolve(__dirname, "..", "..");
const PROTECTED_BRANCHES = new Set(["main", "staging"]);
const PROTECTED_GUARD_FILES = new Set([
  path.join(CLASS_M_ROOT, ".agents", "hooks.json"),
  path.join(CLASS_M_ROOT, ".agents", "scripts", "class-m-guard.mjs"),
]);

function out(obj) {
  process.stdout.write(JSON.stringify(obj) + "\n");
}

function allow() {
  out({ decision: "allow" });
}

function deny(reason) {
  out({ decision: "deny", reason });
}

function isInsideClassM(targetPath) {
  if (!targetPath) return false;
  const resolved = path.resolve(String(targetPath));
  return resolved === CLASS_M_ROOT || resolved.startsWith(CLASS_M_ROOT + path.sep);
}

function getCurrentBranch() {
  try {
    return execFileSync("git", ["-C", CLASS_M_ROOT, "rev-parse", "--abbrev-ref", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
}

function checkCommandTargetsClassM(cmd, cwd) {
  const cdMatch = /^\s*cd\s+["']?(\/[^"'\s;&|]+)/.exec(cmd);
  if (cdMatch && !isInsideClassM(cdMatch[1]) && !cmd.includes(CLASS_M_ROOT)) {
    return false;
  }
  return isInsideClassM(cwd) || cmd.includes(CLASS_M_ROOT);
}

function checkBuildAndDeployGuard(cmd) {
  const segments = cmd.split(/\s*(?:&&|\|\||;|\n|\|)\s*/).filter(Boolean);

  for (const seg of segments) {
    // Block npm/pnpm/yarn/bun build, deploy, cf:dev, or remote staging DB scripts (`npm run dev` remains allowed)
    if (
      /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(build|deploy(?::[\w-]+)?|cf:dev|db:(?:init|seed):staging)\b/i.test(
        seg
      )
    ) {
      return `Blocked by class-m build guard: "${seg.trim()}" runs a build, deploy, or remote staging DB script. Builds and deploys are controlled manually or via GitHub Actions.`;
    }

    // Block direct Eleventy build invocations (allow `--serve`, `--version`, `--help`)
    if (
      /\b(?:@11ty\/)?eleventy\b/i.test(seg) &&
      !/--serve\b/i.test(seg) &&
      !/--(?:version|help)\b/i.test(seg)
    ) {
      return `Blocked by class-m build guard: direct Eleventy builds are disabled (only \`npm run dev\` / \`--serve\` is allowed).`;
    }

    // Block Wrangler deploy / publish / versions / rollback / secret / preview
    if (/\bwrangler\s+(?:deploy|publish|versions|rollback|secret|preview)\b/i.test(seg)) {
      return `Blocked by class-m build guard: "${seg.trim()}" mutates Cloudflare Workers deployments or secrets.`;
    }

    // Block remote D1 execution or database creation/deletion
    if (
      /\bwrangler\s+d1\b/i.test(seg) &&
      (/--remote\b/i.test(seg) || /\bwrangler\s+d1\s+(?:create|delete)\b/i.test(seg))
    ) {
      return `Blocked by class-m build guard: remote D1 mutations are blocked for Antigravity.`;
    }

    // Block Cloudflare `cf` CLI build/deploy
    if (/\bcf\s+(?:deploy|build)\b/i.test(seg)) {
      return `Blocked by class-m build guard: "${seg.trim()}" is blocked.`;
    }
  }

  return null;
}

function checkGitBranchGuard(cmd, branch) {
  const segments = cmd.split(/\s*(?:&&|\|\||;|\n)\s*/).filter(Boolean);

  for (const seg of segments) {
    // Always block pushing to main or staging from any branch (match refspec targets, not branch names like feat/staging-foo)
    if (/\bgit\b.*\bpush\b/i.test(seg)) {
      if (
        /(?:^|\s|:|refs\/heads\/)(?:main|staging)(?:\s|$)/i.test(seg) ||
        PROTECTED_BRANCHES.has(branch)
      ) {
        return `Blocked by class-m branch guard: pushing to protected branch (main/staging) is not allowed.`;
      }
    }

    // Always block force-moving or deleting main or staging
    if (
      /\bgit\b.*\b(?:branch\s+-(?:f|D|d|M|m)|checkout\s+-B|switch\s+-C)\b/i.test(seg) &&
      /(?:^|\s)(?:main|staging)(?:\s|$)/i.test(seg)
    ) {
      return `Blocked by class-m branch guard: mutating or deleting protected branches (main/staging) is not allowed.`;
    }

    // When checked out on main or staging, block mutating git operations & destructive shell writes
    if (PROTECTED_BRANCHES.has(branch)) {
      if (
        /\bgit\b(?:\s+-\S+(?:\s+\S+)?)*\s+(?:commit|merge|rebase|cherry-pick|reset|revert|am|apply|pull|tag|mv|rm)\b/i.test(
          seg
        )
      ) {
        return `Blocked by class-m branch guard: cannot run mutating git command while on protected branch '${branch}'. Create a feature branch off staging first (e.g. \`git checkout -b feat/<name> staging\`).`;
      }

      if (/\b(?:sed\s+-i|tee\s+|rm\s+|mv\s+|cp\s+)\b/i.test(seg)) {
        return `Blocked by class-m branch guard: cannot modify workspace files while on protected branch '${branch}'. Create a feature branch off staging first.`;
      }

      if (/(?:^|[^0-9&])>{1,2}\s*(?!\/dev\/null\b)/.test(seg)) {
        return `Blocked by class-m branch guard: shell file redirection is blocked while on protected branch '${branch}'. Create a feature branch off staging first.`;
      }
    }
  }

  return null;
}

function main() {
  let payload;
  try {
    const raw = fs.readFileSync(0, "utf8");
    payload = raw ? JSON.parse(raw) : {};
  } catch {
    allow();
    return;
  }

  const toolCall = payload.toolCall || {};
  const toolName = String(toolCall.name || "");
  const args = toolCall.args || {};
  const cwd = String(payload.cwd || "");

  if (toolName === "edit_file" || toolName === "write_file") {
    const targetPath = args.Path || args.path || "";
    if (!isInsideClassM(targetPath)) {
      allow();
      return;
    }

    const resolvedTarget = path.resolve(String(targetPath));
    if (PROTECTED_GUARD_FILES.has(resolvedTarget)) {
      deny(
        `Blocked by class-m workflow guard: Antigravity cannot modify its own guard files (${path.relative(CLASS_M_ROOT, resolvedTarget)}). Edit them manually if you want to change the rules.`
      );
      return;
    }

    const branch = getCurrentBranch();
    if (PROTECTED_BRANCHES.has(branch)) {
      deny(
        `Blocked by class-m branch guard: cannot edit or write files while on protected branch '${branch}'. Create a feature branch off staging first (e.g. \`git checkout -b feat/<name> staging\`).`
      );
      return;
    }

    allow();
    return;
  }

  if (toolName === "run_command") {
    const cmd = String(args.CommandLine || args.commandLine || "");
    if (!checkCommandTargetsClassM(cmd, cwd)) {
      allow();
      return;
    }

    const buildDeny = checkBuildAndDeployGuard(cmd);
    if (buildDeny) {
      deny(buildDeny);
      return;
    }

    const branch = getCurrentBranch();
    const branchDeny = checkGitBranchGuard(cmd, branch);
    if (branchDeny) {
      deny(branchDeny);
      return;
    }

    allow();
    return;
  }

  allow();
}

main();
