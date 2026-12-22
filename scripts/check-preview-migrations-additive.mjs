#!/usr/bin/env node
/**
 * Pull request gate for Drizzle migrations. It reads files only and never connects to a database.
 *
 * Refuses migrations that look destructive, because the previous app version keeps serving after
 * Production DB Migration runs on main and has to work with the new schema.
 *
 * Compares drizzle/*.sql against origin/main when available; otherwise scans all
 * SQL files in the working tree.
 *
 * Also refuses an out-of-order journal. Drizzle applies only entries whose `when` is later than the
 * last applied one, so an entry with an earlier `when` would be skipped without an error.
 * `--journal-only` runs just that check (used on main before migrating).
 */
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

export const FORBIDDEN = [
  { name: "DROP TABLE", re: /\bdrop\s+table\b/i },
  { name: "DROP COLUMN", re: /\bdrop\s+column\b/i },
  { name: "TRUNCATE", re: /\btruncate\b/i },
  { name: "DELETE FROM", re: /\bdelete\s+from\b/i },
  { name: "ALTER TYPE … DROP", re: /\balter\s+type\b[\s\S]{0,80}\bdrop\b/i },
  { name: "DROP SCHEMA", re: /\bdrop\s+schema\b/i },
];

// Reviewed runtime retention for the new Workbench versions table. This definition
// performs no DELETE while the migration is applied. Match its exact SQL so a
// broader body, another table, or a top-level DELETE still fails the gate.
const workbenchRetentionDefinition = `CREATE OR REPLACE FUNCTION public.prune_workbench_versions()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  DELETE FROM public.workbench_document_versions
    WHERE id IN (
      SELECT id FROM public.workbench_document_versions
      WHERE document_id = NEW.document_id AND user_id = NEW.user_id
      ORDER BY created_at DESC, id DESC OFFSET 50
    );
  RETURN NEW;
END;
$$;`;

function migrationSqlForCheck(name, sql) {
  if (name !== "0028_workbench_document_versions.sql" ||
      !/^CREATE TABLE IF NOT EXISTS "workbench_document_versions" \(/m.test(sql)) return sql;
  return sql.replace(workbenchRetentionDefinition, "");
}

/** @param {string} sql */
export function findForbiddenPatterns(sql) {
  /** @type {string[]} */
  const hits = [];
  for (const rule of FORBIDDEN) {
    if (rule.re.test(sql)) hits.push(rule.name);
  }
  return hits;
}

/** @param {{ idx: number, when: number, tag: string }[]} entries */
export function findJournalProblems(entries) {
  /** @type {string[]} */
  const problems = [];
  entries.forEach((entry, index) => {
    if (entry.idx !== index) problems.push(`${entry.tag}: journal idx ${entry.idx}, expected ${index}`);
    const previous = entries[index - 1];
    if (previous && entry.when <= previous.when) {
      problems.push(`${entry.tag}: journal "when" is not later than ${previous.tag}, so Drizzle would skip it`);
    }
  });
  return problems;
}

/**
 * @param {string} root
 * @param {{ changedNames?: string[] | null }} [opts]
 * `changedNames: []` = diff known, zero SQL changes (pass without scanning history).
 * `changedNames: null` / unresolved git diff = scan all drizzle SQL (fail closed on forbidden patterns).
 */
export function checkAdditiveMigrations(root, opts = {}) {
  const drizzleDir = join(root, "drizzle");
  const changed = opts.changedNames !== undefined ? opts.changedNames : filesChangedVsMain(root);
  /** @type {string[]} */
  let targets;
  /** @type {"vs_main" | "vs_main_empty" | "all_files"} */
  let mode;
  if (changed === null) {
    targets = readdirSync(drizzleDir)
      .filter((name) => name.endsWith(".sql"))
      .sort();
    mode = "all_files";
  } else if (changed.length === 0) {
    targets = [];
    mode = "vs_main_empty";
  } else {
    targets = changed;
    mode = "vs_main";
  }
  /** @type {string[]} */
  const problems = [];

  for (const name of targets) {
    const path = join(drizzleDir, name);
    if (!existsSync(path)) {
      problems.push(`${name}: missing on disk`);
      continue;
    }
    // Normalize CRLF (e.g. Windows autocrlf checkouts) so the exact reviewed
    // retention match behaves the same as on CI; forbidden patterns ignore whitespace.
    const sql = readFileSync(path, "utf8").replace(/\r\n/g, "\n");
    for (const hit of findForbiddenPatterns(migrationSqlForCheck(name, sql))) {
      problems.push(`${name}: forbidden pattern ${hit}`);
    }
  }

  return {
    targets,
    mode,
    comparedToMain: mode === "vs_main" || mode === "vs_main_empty",
    problems,
  };
}

/** @param {string} root */
function filesChangedVsMain(root) {
  try {
    const out = execFileSync("git", ["diff", "--name-only", "origin/main...HEAD", "--", "drizzle/*.sql"], {
      cwd: root,
      encoding: "utf8",
    });
    return out
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.endsWith(".sql"))
      .map((line) => line.replace(/^drizzle\//, ""));
  } catch {
    return null;
  }
}

function main() {
  const root = process.cwd();
  const journal = JSON.parse(readFileSync(join(root, "drizzle", "meta", "_journal.json"), "utf8"));
  const journalProblems = findJournalProblems(journal.entries);
  if (journalProblems.length) {
    for (const problem of journalProblems) console.error(`::error::${problem}`);
    console.error("::error::Rebase on main and regenerate the migration so it sorts last.");
    process.exit(1);
  }
  console.log(`journal order ok (${journal.entries.length} entries)`);
  if (process.argv.includes("--journal-only")) return;

  const result = checkAdditiveMigrations(root);
  if (result.problems.length) {
    console.error("::error::Migrations must be strictly additive: the previous app version keeps serving after they run.");
    for (const problem of result.problems) console.error(`::error::${problem}`);
    console.error(
      "::error::Split the change: ship the additive part first and remove old schema in a later, separately reviewed step.",
    );
    process.exit(1);
  }

  if (result.mode === "vs_main_empty") {
    console.log("additive check ok (no new/changed drizzle SQL vs origin/main)");
  } else if (result.mode === "vs_main") {
    console.log(`additive check ok (${result.targets.length} new/changed drizzle SQL vs origin/main)`);
  } else {
    console.log(`additive check ok (scanned ${result.targets.length} drizzle SQL files)`);
  }
}

const isDirectRun =
  process.argv[1] &&
  (process.argv[1].endsWith("check-preview-migrations-additive.mjs") ||
    process.argv[1].includes("check-preview-migrations-additive"));

if (isDirectRun) main();
