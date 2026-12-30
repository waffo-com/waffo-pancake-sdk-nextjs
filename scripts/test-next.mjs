/**
 * Runs the packed package inside real Next.js apps.
 *
 * Packs `dist` once, then for each Next.js version, in parallel: install the tarball, `next build`
 * an App Router webhook route, `next start` it, and send signed and forged requests. The same
 * tarball is also checked from plain Node (ESM + CJS) and from TypeScript (.d.ts + .d.cts).
 *
 * Run through `npm run test:next`, which builds `dist` first. Servers listen on 127.0.0.1, one port
 * per version starting at TEST_NEXT_PORT (default 43710).
 */
import { spawn } from "node:child_process";
import { createSign, generateKeyPairSync } from "node:crypto";
import { rmSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import ts from "typescript";

const PACKAGE_NAME = "@waffo/pancake-nextjs";
const REPO_DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const FIRST_PORT = Number(process.env.TEST_NEXT_PORT ?? 43710);
const COMMAND_TIMEOUT_MS = 240_000;
const READY_TIMEOUT_MS = 30_000;
const REQUEST_TIMEOUT_MS = 10_000;

const REACT_18 = { react: "18.3.1", types: "18.3.33" };
const REACT_19 = { react: "19.3.1", types: "19.3.4" };
const APPS = [
  { next: "14.2.35", ...REACT_18 },
  { next: "15.5.31", ...REACT_19 },
  { next: "16.5.3", ...REACT_19 },
];

const ROUTE_SOURCE = `import { appendFile } from "node:fs/promises";

import { Webhook } from "${PACKAGE_NAME}/server";

export const POST = Webhook({
  verifyOptions: { publicKey: process.env.TEST_WEBHOOK_PUBLIC_KEY },
  onOrderCompleted: async (event) => {
    await appendFile(process.env.TEST_WEBHOOK_CALLS_FILE!, event.eventId + "\\n");
  },
});
`;

/** Same module settings as the tsconfig.json that create-next-app writes. */
const TSCONFIG = {
  compilerOptions: {
    lib: ["dom", "dom.iterable", "esnext"],
    strict: true,
    noEmit: true,
    esModuleInterop: true,
    module: "esnext",
    moduleResolution: "bundler",
    resolveJsonModule: true,
    isolatedModules: true,
    skipLibCheck: true,
    jsx: "preserve",
    incremental: true,
    plugins: [{ name: "next" }],
  },
  include: ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
  exclude: ["node_modules"],
};

// ============================================================
// Child processes
// ============================================================

/** Running children. Each leads its own process group, so workers it forks die with it. */
const children = new Set();

function killGroup(child) {
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    // The whole group has already exited
  }
}

function start(command, args, options) {
  const child = spawn(command, args, { ...options, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  const handle = { child, output: "", exited: undefined };
  child.stdout.on("data", (chunk) => (handle.output += chunk));
  child.stderr.on("data", (chunk) => (handle.output += chunk));
  handle.exited = new Promise((resolve) => {
    child.on("error", (error) => {
      children.delete(child);
      resolve(error.message);
    });
    child.on("exit", (code, signal) => {
      killGroup(child);
      children.delete(child);
      resolve(signal ?? code);
    });
  });
  children.add(child);
  return handle;
}

async function run(label, command, args, options) {
  const handle = start(command, args, options);
  const timer = setTimeout(() => {
    handle.output += `\nTimed out after ${COMMAND_TIMEOUT_MS} ms`;
    killGroup(handle.child);
  }, COMMAND_TIMEOUT_MS);
  const result = await handle.exited;
  clearTimeout(timer);
  if (result !== 0) {
    throw new Error(`${label} failed (${result})\n${handle.output}`);
  }
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

// ============================================================
// Next.js apps
// ============================================================

async function installApp(workDir, tarball, app) {
  const dir = path.join(workDir, `next-${app.next}`);
  const routeDir = path.join(dir, "app/api/webhooks/waffo");
  await mkdir(routeDir, { recursive: true });
  await writeFile(path.join(routeDir, "route.ts"), ROUTE_SOURCE);
  await writeFile(path.join(dir, "tsconfig.json"), JSON.stringify(TSCONFIG));
  /* eslint-disable @typescript-eslint/naming-convention -- npm package names */
  await writeFile(
    path.join(dir, "package.json"),
    JSON.stringify({
      name: `test-next-${app.next}`,
      private: true,
      dependencies: { [PACKAGE_NAME]: `file:${tarball}`, next: app.next, react: app.react, "react-dom": app.react },
      devDependencies: { "@types/node": "20.19.39", "@types/react": app.types, typescript: "5.9.3" },
    }),
  );
  /* eslint-enable @typescript-eslint/naming-convention */
  await run(`next ${app.next}: npm install`, "npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd: dir });
  return dir;
}

function sign(body, privateKey) {
  const timestamp = Date.now();
  const signature = createSign("RSA-SHA256").update(`${timestamp}.${body}`).sign(privateKey, "base64");
  return `t=${timestamp},v1=${signature}`;
}

function createEventBody(eventId, orderId = "ORD_test") {
  return JSON.stringify({ eventId, eventType: "order.completed", data: { orderId } });
}

async function waitUntilReady(server, url) {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  let exitResult;
  server.exited.then((result) => (exitResult = result));
  while (Date.now() < deadline) {
    assert(exitResult === undefined, `next start exited early (${exitResult})\n${server.output}`);
    try {
      await fetch(url, { signal: AbortSignal.timeout(1_000) });
      return;
    } catch {
      await sleep(200);
    }
  }
  throw new Error(`next start was not ready after ${READY_TIMEOUT_MS} ms\n${server.output}`);
}

async function testApp(dir, app, port) {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const { privateKey: otherPrivateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const callsFile = path.join(dir, "handler-calls.txt");
  await writeFile(callsFile, "");

  const nextBin = path.join(dir, "node_modules/next/dist/bin/next");
  const options = {
    cwd: dir,
    env: {
      ...process.env,
      NEXT_TELEMETRY_DISABLED: "1",
      TEST_WEBHOOK_PUBLIC_KEY: publicKey.export({ type: "spki", format: "pem" }),
      TEST_WEBHOOK_CALLS_FILE: callsFile,
    },
  };
  await run("next build", process.execPath, [nextBin, "build"], options);

  const server = start(process.execPath, [nextBin, "start", "-H", "127.0.0.1", "-p", String(port)], options);
  try {
    const origin = `http://127.0.0.1:${port}`;
    await waitUntilReady(server, origin);

    const validBody = createEventBody("evt_valid");
    const originalBody = createEventBody("evt_tampered");
    const cases = [
      { name: "valid signature", status: 200, body: validBody, signature: sign(validBody, privateKey) },
      {
        name: "tampered body",
        status: 401,
        body: createEventBody("evt_tampered", "ORD_other"),
        signature: sign(originalBody, privateKey),
      },
      {
        name: "wrong signature",
        status: 401,
        body: createEventBody("evt_wrong_signature"),
        signature: sign(createEventBody("evt_wrong_signature"), otherPrivateKey),
      },
      { name: "missing signature", status: 401, body: createEventBody("evt_missing_signature") },
    ];

    for (const { name, status, body, signature } of cases) {
      const response = await fetch(`${origin}/api/webhooks/waffo`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(signature && { "X-Waffo-Signature": signature }) },
        body,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const text = await response.text();
      assert(response.status === status, `${name}: expected ${status}, got ${response.status} ${text}\n${server.output}`);
      // A 401 for another reason, such as an expired timestamp, would hide a broken signature check
      assert(status === 200 || /signature/i.test(text), `${name}: 401 is not about the signature: ${text}`);
    }

    const calls = await readFile(callsFile, "utf8");
    assert(calls === "evt_valid\n", `handler must run once, for evt_valid only; got ${JSON.stringify(calls)}`);
  } finally {
    killGroup(server.child);
    await server.exited;
  }
}

// ============================================================
// Plain Node and TypeScript consumers
// ============================================================

async function testNodeImports(dir) {
  const check = `if (typeof Webhook !== "function") throw new Error("Webhook is " + typeof Webhook);`;
  for (const entry of [PACKAGE_NAME, `${PACKAGE_NAME}/server`]) {
    const esm = `import { Webhook } from "${entry}"; ${check}`;
    const cjs = `const { Webhook } = require("${entry}"); ${check}`;
    await run(`ESM import of ${entry}`, process.execPath, ["--input-type=module", "-e", esm], { cwd: dir });
    await run(`CJS require of ${entry}`, process.execPath, ["--input-type=commonjs", "-e", cjs], { cwd: dir });
  }
}

async function testTypes(dir) {
  const source = `import type { WebhookConfig as MainConfig } from "${PACKAGE_NAME}";
import type { WebhookConfig as ServerConfig } from "${PACKAGE_NAME}/server";

export const main: MainConfig = { onOrderCompleted: (event) => console.log(event.data.orderId) };
export const server: ServerConfig = main;
`;
  // .mts resolves the .d.ts files, .cts resolves the .d.cts files
  const files = [path.join(dir, "consumer.mts"), path.join(dir, "consumer.cts")];
  await Promise.all(files.map((file) => writeFile(file, source)));

  const program = ts.createProgram(files, {
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    types: ["node"],
    typeRoots: [path.join(dir, "node_modules/@types")],
  });
  const diagnostics = ts.getPreEmitDiagnostics(program);
  assert(
    diagnostics.length === 0,
    `type check failed\n${ts.formatDiagnostics(diagnostics, {
      getCanonicalFileName: (name) => name,
      getCurrentDirectory: () => dir,
      getNewLine: () => "\n",
    })}`,
  );

  const checker = program.getTypeChecker();
  for (const file of files) {
    for (const statement of program.getSourceFile(file).statements.filter(ts.isImportDeclaration)) {
      const entry = statement.moduleSpecifier.text;
      const exports = checker.getExportsOfModule(checker.getSymbolAtLocation(statement.moduleSpecifier));
      for (const name of ["Webhook", "WebhookConfig"]) {
        const label = `${name} from ${entry} in ${path.basename(file)}`;
        const symbol = exports.find((candidate) => candidate.name === name);
        assert(symbol, `${label}: not exported`);
        const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
        const tag = target.getJsDocTags(checker).find((candidate) => candidate.name === "deprecated");
        const shouldBeDeprecated = entry === PACKAGE_NAME && name === "Webhook";
        assert(Boolean(tag) === shouldBeDeprecated, `${label}: @deprecated should be ${shouldBeDeprecated ? "present" : "absent"}`);
        assert(!tag || ts.displayPartsToString(tag.text).includes(`${PACKAGE_NAME}/server`), `${label}: @deprecated must point to /server`);
      }
    }
  }
}

// ============================================================
// Main
// ============================================================

async function timed(label, task) {
  const startedAt = Date.now();
  const seconds = () => ((Date.now() - startedAt) / 1000).toFixed(1);
  try {
    await task();
    console.log(`PASS ${label} (${seconds()}s)`);
    return true;
  } catch (error) {
    console.error(`FAIL ${label} (${seconds()}s)\n${error.message}`);
    return false;
  }
}

async function main(workDir) {
  await run("npm pack", "npm", ["pack", "--ignore-scripts", "--pack-destination", workDir], { cwd: REPO_DIR });
  const tarball = path.join(
    workDir,
    (await readdir(workDir)).find((name) => name.endsWith(".tgz")),
  );
  const dirs = await Promise.all(APPS.map((app) => installApp(workDir, tarball, app)));

  // Separate directory, so that `next build` does not pick up the consumer files
  const consumerDir = path.join(workDir, "consumer");
  await mkdir(consumerDir);
  await symlink(path.join(dirs[0], "node_modules"), path.join(consumerDir, "node_modules"));

  const results = await Promise.all([
    ...APPS.map((app, index) => timed(`Next.js ${app.next}`, () => testApp(dirs[index], app, FIRST_PORT + index))),
    timed("plain Node ESM and CJS", () => testNodeImports(consumerDir)),
    timed("TypeScript declarations", () => testTypes(consumerDir)),
  ]);
  return results.every(Boolean);
}

const workDir = await realpath(await mkdtemp(path.join(tmpdir(), "pancake-nextjs-")));
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    children.forEach(killGroup);
    rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    process.exit(1);
  });
}

try {
  if (!(await main(workDir))) {
    process.exitCode = 1;
  }
} finally {
  children.forEach(killGroup);
  await rm(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
