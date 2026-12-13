import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { run, validate } from "./ci-admin-suites.mjs";

const files = ["e2e/one.e2e.ts", "e2e/sub/two.e2e.ts"];
const valid = { a: [files[0]], b: [files[1]] };

test("the two groups must be nonempty and partition all mock specs exactly once", () => {
  validate(valid, files);
  for (const bad of [
    { ...valid, c: files },
    { a: files },
    { a: files, b: [] },
    { a: files[0], b: valid.b },
    { ...valid, b: files },
    { ...valid, a: [...valid.a, ...valid.a] },
    { ...valid, a: ["e2e/stale.e2e.ts"] },
    { ...valid, a: [...valid.a, "e2e/mock-auth-api.ts"] },
    { ...valid, a: [...valid.a, "../e2e/one.e2e.ts"] },
  ])
    assert.throws(() => validate(bad, files));
  assert.throws(
    () => validate(valid, [...files, "e2e/new.e2e.ts"]),
    /new.e2e.ts/,
  );
});

test("invalid selections never start a child and check only validates", () => {
  let calls = 0;
  const child = () => {
    calls++;
    return { status: 0 };
  };
  for (const args of [
    [],
    ["--suite"],
    ["--suite", ""],
    ["--suite", "c"],
    ["--suite", "constructor"],
    ["--suite", "a", "--grep", "one"],
    ["--check", "b"],
  ])
    assert.throws(() => run(args, child));
  assert.equal(run(["--check"], child), 0);
  assert.equal(calls, 0);
});

test("the runner forwards Playwright failures, signals and launch errors", () => {
  const args = ["--suite", "a"];
  assert.equal(
    run(args, () => ({ status: 17 })),
    17,
  );
  assert.notEqual(
    run(args, () => ({ status: null, signal: "SIGTERM" })),
    0,
  );
  assert.throws(
    () => run(args, () => ({ error: Error("launch failed") })),
    /launch failed/,
  );
});

test("the exact CI selectors discover the full unsplit Playwright inventory without duplicates", () => {
  function list(command, args, { cwd }) {
    const result = spawnSync(command, [...args, "--list", "--reporter=json"], {
      cwd,
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    });
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout);
    assert.deepEqual(report.errors, []);
    assert.equal(report.config.workers, 1);
    assert.equal(report.config.fullyParallel, false);
    for (const project of report.config.projects)
      assert.equal(project.retries, 0);
    const identities = [];
    function visit(suite, titles) {
      for (const spec of suite.specs) {
        for (const entry of spec.tests) {
          identities.push(
            JSON.stringify([
              entry.projectName,
              spec.file,
              spec.line,
              spec.column,
              ...titles,
              spec.title,
              entry.expectedStatus,
            ]),
          );
        }
      }
      for (const child of suite.suites ?? [])
        visit(child, [...titles, child.title]);
    }
    for (const suite of report.suites) visit(suite, [suite.title]);
    assert.ok(identities.length);
    return identities;
  }

  let full;
  const selected = [];
  for (const group of ["a", "b"]) {
    assert.equal(
      run(["--suite", group], (command, args, options) => {
        assert.equal(args[1], "test");
        full ??= list(command, args.slice(0, 2), options);
        selected.push(...list(command, args, options));
        return { status: 0 };
      }),
      0,
    );
  }
  assert.equal(new Set(selected).size, selected.length);
  assert.deepEqual(selected.sort(), full.sort());
});
