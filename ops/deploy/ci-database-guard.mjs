import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const databases = {
  checks: "invitation_qa_checks",
  "real-journey": "invitation_qa_journey",
  "real-import": "invitation_qa_import",
};
const rejected = () =>
  new Error(
    "CI database guard rejected the target or could not verify its identity.",
  );

export function validateEnvironment(job, env) {
  // pg falls back to process.env.PGOPTIONS even when given options: "".
  if (
    !Object.hasOwn(databases, job) ||
    env.PGOPTIONS ||
    process.env.PGOPTIONS ||
    env.INVITATION_WORKFLOW_TEST !== "1" ||
    env.INVITATION_DATABASE_TESTS !== "1"
  )
    throw rejected();
  let url;
  try {
    url = new URL(env.DATABASE_URL);
  } catch {
    throw rejected();
  }
  // Reject URI options that could redirect the driver or change the role/schema.
  if (
    !["postgresql:", "postgres:"].includes(url.protocol) ||
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
    url.port !== "5432" ||
    url.username !== "invitation_ci" ||
    !url.password ||
    url.pathname !== `/${databases[job]}` ||
    url.hash ||
    !["", "?schema=public"].includes(url.search)
  )
    throw rejected();
  let password;
  try {
    password = decodeURIComponent(url.password);
  } catch {
    throw rejected();
  }
  return {
    host: url.hostname === "[::1]" ? "::1" : url.hostname,
    port: 5432,
    database: databases[job],
    user: "invitation_ci",
    password,
    ssl: false,
    connectionTimeoutMillis: 5000,
    query_timeout: 5000,
  };
}

function createPgClient(config) {
  const require = createRequire(
    new URL("../../apps/api/package.json", import.meta.url),
  );
  const { Client } = require("pg");
  return new Client(config);
}

export async function verifyDatabase({
  job,
  env = process.env,
  createClient = createPgClient,
}) {
  const config = validateEnvironment(job, env);
  try {
    const client = createClient(config);
    try {
      await client.connect();
      const { rows } = await client.query(
        "SELECT current_database() AS database, current_user AS username",
      );
      if (
        rows.length !== 1 ||
        rows[0].database !== config.database ||
        rows[0].username !== config.user
      )
        throw rejected();
      return { database: rows[0].database, username: rows[0].username };
    } finally {
      await client.end();
    }
  } catch {
    // Driver errors can contain credentials or server-supplied details.
    throw rejected();
  }
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  try {
    if (process.argv.length !== 4 || process.argv[2] !== "--job")
      throw rejected();
    const identity = await verifyDatabase({ job: process.argv[3] });
    console.log(
      `CI database identity verified: ${identity.database} (${identity.username}).`,
    );
  } catch {
    console.error(rejected().message);
    process.exitCode = 1;
  }
}
