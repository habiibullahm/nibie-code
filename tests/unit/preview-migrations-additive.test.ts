import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  checkAdditiveMigrations,
  findForbiddenPatterns,
  findJournalProblems,
} from "../../scripts/check-preview-migrations-additive.mjs";

describe("pull request migration gate", () => {
  const workflow = (name: string) =>
    readFileSync(join(process.cwd(), ".github", "workflows", name), "utf8").replace(/\r\n/g, "\n");

  it("gives the pull request workflow no way to reach a database", () => {
    const yaml = workflow("preview-app-db-migration.yml");
    expect(yaml).not.toMatch(/secrets\.|environment:|db:migrate|DATABASE_URL|POSTGRES_URL|workflow_dispatch/);
  });

  it("migrates production only from main, after the journal order check", () => {
    const yaml = workflow("production-db-migration.yml");
    expect(yaml).toContain("if: github.ref == 'refs/heads/main'");
    expect(yaml).not.toMatch(/^\s+pull_request/m);
    expect(yaml.indexOf("--journal-only")).toBeGreaterThan(-1);
    expect(yaml.indexOf("--journal-only")).toBeLessThan(yaml.indexOf("npm run db:migrate"));
  });

  it("flags journal entries Drizzle would skip, and accepts the committed journal", () => {
    const entry = (idx: number, when: number) => ({ idx, when, tag: `000${idx}_x` });
    expect(findJournalProblems([entry(0, 1), entry(1, 2)])).toEqual([]);
    expect(findJournalProblems([entry(0, 2), entry(1, 1)])).toHaveLength(1);
    expect(findJournalProblems([entry(0, 2), entry(1, 2)])).toHaveLength(1);
    expect(findJournalProblems([entry(0, 1), entry(2, 2)])).toHaveLength(1);
    const journal = JSON.parse(readFileSync(join(process.cwd(), "drizzle", "meta", "_journal.json"), "utf8"));
    expect(findJournalProblems(journal.entries)).toEqual([]);
  });

  it("accepts additive create/alter patterns", () => {
    const sql = `
      CREATE TABLE "widgets" ("id" uuid PRIMARY KEY);
      ALTER TABLE "widgets" ADD COLUMN "name" text;
      CREATE OR REPLACE FUNCTION public.touch_widget() RETURNS void AS $$ BEGIN END; $$ LANGUAGE plpgsql;
    `;
    expect(findForbiddenPatterns(sql)).toEqual([]);
  });

  it("flags destructive patterns", () => {
    expect(findForbiddenPatterns("DROP TABLE public.widgets;")).toContain("DROP TABLE");
    expect(findForbiddenPatterns("ALTER TABLE t DROP COLUMN x;")).toContain("DROP COLUMN");
    expect(findForbiddenPatterns("TRUNCATE public.widgets;")).toContain("TRUNCATE");
    expect(findForbiddenPatterns("DELETE FROM public.widgets WHERE true;")).toContain("DELETE FROM");
    expect(findForbiddenPatterns("DROP SCHEMA public CASCADE;")).toContain("DROP SCHEMA");
    expect(findForbiddenPatterns("ALTER TYPE weekly_usage_mode DROP VALUE 'x';")).toContain("ALTER TYPE … DROP");
  });

  it("reports problems only for the provided changed SQL names", () => {
    const root = mkdtempSync(join(tmpdir(), "preview-mig-"));
    const drizzleDir = join(root, "drizzle");
    mkdirSync(drizzleDir);
    writeFileSync(join(drizzleDir, "0099_safe.sql"), "CREATE TABLE safe (id uuid PRIMARY KEY);\n");
    writeFileSync(join(drizzleDir, "0100_bad.sql"), "DELETE FROM public.safe;\n");

    const ok = checkAdditiveMigrations(root, { changedNames: ["0099_safe.sql"] });
    expect(ok.problems).toEqual([]);
    expect(ok.mode).toBe("vs_main");
    expect(ok.comparedToMain).toBe(true);

    const bad = checkAdditiveMigrations(root, { changedNames: ["0100_bad.sql"] });
    expect(bad.problems).toEqual(["0100_bad.sql: forbidden pattern DELETE FROM"]);
  });

  it("passes when the main diff is empty without scanning historical DELETE FROM migrations", () => {
    const root = mkdtempSync(join(tmpdir(), "preview-mig-empty-"));
    const drizzleDir = join(root, "drizzle");
    mkdirSync(drizzleDir);
    writeFileSync(join(drizzleDir, "0001_legacy.sql"), "DELETE FROM public.widgets;\n");

    const empty = checkAdditiveMigrations(root, { changedNames: [] });
    expect(empty.mode).toBe("vs_main_empty");
    expect(empty.targets).toEqual([]);
    expect(empty.problems).toEqual([]);
  });
  it("allows only the reviewed bounded runtime retention definition, never migration-time deletes", () => {
    const root = mkdtempSync(join(tmpdir(), "preview-workbench-"));
    mkdirSync(join(root, "drizzle"));
    const name = "0028_workbench_document_versions.sql";
    const sql = readFileSync(join(process.cwd(), "drizzle", name), "utf8");
    const check = (text: string) => {
      writeFileSync(join(root, "drizzle", name), text);
      return checkAdditiveMigrations(root, { changedNames: [name] }).problems;
    };
    expect(check(sql)).toEqual([]);
    expect(check(sql.replace(/\r?\n/g, "\r\n"))).toEqual([]);
    expect(check(`${sql}\nDELETE FROM public.workbench_document_versions;`)).toContain(`${name}: forbidden pattern DELETE FROM`);
    expect(check(sql.replace("ORDER BY created_at DESC, id DESC OFFSET 50", "ORDER BY created_at DESC, id DESC OFFSET 0"))).toContain(`${name}: forbidden pattern DELETE FROM`);
    expect(check(sql.replace("DELETE FROM public.workbench_document_versions", "DELETE FROM public.messages"))).toContain(`${name}: forbidden pattern DELETE FROM`);
  });

});
