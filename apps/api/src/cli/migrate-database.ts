// `pnpm db:migrate`: schema migrations, the job queue schema, then the runtime
// login. Everything here runs as the migration (owner) role; the API and worker
// then connect with DATABASE_URL and only get the runtime grants.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { migrateJobQueue } from "@althius/adapters";
import { loadRootEnv } from "@althius/core/node/load-root-env";
import {
  databaseUrls,
  deployMigrations,
  provisionRuntimeRole,
  RUNTIME_ROLE,
  SINGLE_DATABASE_URL_WARNING,
} from "@althius/db";

loadRootEnv();
const urls = databaseUrls(process.env);
const dbPackageDir = (() => {
  const local = fileURLToPath(new URL("../../../../packages/db", import.meta.url));
  if (existsSync(local)) return local;
  return execFileSync(
    "pnpm",
    ["--filter", "@althius/db", "exec", process.platform === "win32" ? "cd" : "pwd"],
    {
      encoding: "utf8",
      shell: process.platform === "win32",
    },
  ).trim();
})();
await deployMigrations({
  migrationUrl: urls.migrationUrl,
  dbPackageDir,
});
await migrateJobQueue(urls.migrationUrl);

if (!urls.separate) {
  process.stderr.write(`WARNING: ${SINGLE_DATABASE_URL_WARNING}\n`);
} else {
  const { warning } = await provisionRuntimeRole(urls.migrationUrl, urls.url);
  if (warning) process.stderr.write(`WARNING: ${warning}\n`);
  else process.stdout.write(`Runtime login is ready (member of ${RUNTIME_ROLE}).\n`);
}
