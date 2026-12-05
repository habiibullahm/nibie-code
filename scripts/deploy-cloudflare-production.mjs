import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: "inherit", ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function git(...args) {
  const result = spawnSync("git", args, { encoding: "utf8" });
  if (result.error || result.status !== 0) throw new Error(`git ${args[0]} failed`);
  return result.stdout.trim();
}

run(process.execPath, ["scripts/check-release.mjs", "--require-clean"]);
const sha = git("rev-parse", "HEAD");
const branch = git("branch", "--show-current");
if (!/^[0-9a-f]{40,64}$/.test(sha) || !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/.test(branch)) {
  throw new Error("A valid commit and branch are required");
}
if (branch !== "main" || git("rev-parse", "refs/remotes/origin/main") !== sha) {
  throw new Error("Production requires main at the freshly fetched origin/main commit");
}
if (!process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()) throw new Error("NEXT_PUBLIC_SUPABASE_URL is required for the production build");
if (!process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() && !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()) {
  throw new Error("A public Supabase key is required for the production build");
}

const env = {
  ...process.env,
  NEXT_PUBLIC_APP_URL: "https://chat.nibie.app",
  RELEASE_GIT_COMMIT_SHA: sha,
  RELEASE_GIT_COMMIT_REF: branch,
  RELEASE_ENV: "production",
};
const packageRoot = "node_modules/@opennextjs/cloudflare";
const packageInfo = JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8"));
const cli = join(packageRoot, packageInfo.bin["opennextjs-cloudflare"]);
run(process.execPath, [cli, "build"], { env });
run(process.execPath, ["scripts/check-release.mjs", "--require-clean"]);
if (git("rev-parse", "HEAD") !== sha || git("branch", "--show-current") !== branch || git("rev-parse", "refs/remotes/origin/main") !== sha) {
  throw new Error("Git revision changed during build");
}
run(process.execPath, [cli, "deploy", "--", "--keep-vars", "--var", `RELEASE_GIT_COMMIT_SHA:${sha}`, "--var", `RELEASE_GIT_COMMIT_REF:${branch}`, "--var", "RELEASE_ENV:production"], { env });
