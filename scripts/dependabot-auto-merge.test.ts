import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const workflow = Bun.YAML.parse(
  readFileSync(new URL("../.github/workflows/dependabot-auto-merge.yml", import.meta.url), "utf8"),
) as any;
const script = workflow.jobs["auto-merge"].steps.find(
  (step: any) => step.name === "Auto approve and enable auto-merge",
).with.script;
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const ready = {
  id: "PR_test", state: "OPEN", headRefOid: "expected-sha",
  mergeStateStatus: "CLEAN", autoMergeRequest: null,
};
const statusError = (status: string) => Object.assign(new Error("GraphQL rejected auto-merge"), {
  errors: [{ type: "UNPROCESSABLE", message: `Pull request Pull request is in ${status} status` }],
});

async function run(options: {
  initial?: any;
  latest?: any;
  enableError?: Error;
  mergeResult?: { merged: boolean; message: string };
  mergeError?: Error;
} = {}) {
  const approvals: any[] = [];
  const enables: any[] = [];
  const merges: any[] = [];
  const failures: string[] = [];
  let reads = 0;
  const github = {
    graphql: async (query: string, variables: any) => {
      if (query.includes("enablePullRequestAutoMerge(input:")) {
        enables.push(variables);
        if (options.enableError) throw options.enableError;
        return {};
      }
      return { repository: {
        mergeCommitAllowed: false, squashMergeAllowed: true, rebaseMergeAllowed: true,
        pullRequest: reads++ === 0 ? options.initial ?? ready : options.latest ?? ready,
      } };
    },
    rest: { pulls: {
      createReview: async (request: any) => { approvals.push(request); },
      merge: async (request: any) => {
        merges.push(request);
        if (options.mergeError) throw options.mergeError;
        return { data: options.mergeResult ?? { merged: true, message: "Merged" } };
      },
    } },
  };
  let error: unknown;
  try {
    await new AsyncFunction("github", "context", "core", "process", script)(
      github,
      { repo: { owner: "owner", repo: "repo" }, payload: { pull_request: {
        number: 864, head: { sha: "expected-sha" },
      } } },
      { info: () => {}, setFailed: (message: string) => failures.push(message) },
      { env: { UPDATE_TYPE: "version-update:semver-patch" } },
    );
  } catch (caught) { error = caught; }
  return { approvals, enables, merges, failures, error };
}

test("enrolls a blocked PR in auto-merge with its expected head", async () => {
  const result = await run({ initial: { ...ready, mergeStateStatus: "BLOCKED" } });
  expect(result.error).toBeUndefined();
  expect(result.approvals).toEqual([{
    owner: "owner", repo: "repo", pull_number: 864,
    commit_id: "expected-sha", event: "APPROVE",
  }]);
  expect(result.enables).toEqual([{ pullRequestId: "PR_test", mergeMethod: "SQUASH", expectedHeadOid: "expected-sha" }]);
  expect(result.merges).toEqual([]);
});

for (const status of ["clean", "unstable"]) {
  test(`merges normally when auto-merge rejects an already ${status} PR`, async () => {
    const result = await run({ enableError: statusError(status), latest: {
      ...ready, mergeStateStatus: status.toUpperCase(),
    } });
    expect(result.error).toBeUndefined();
    expect(result.failures).toEqual([]);
    expect(result.merges).toEqual([{
      owner: "owner", repo: "repo", pull_number: 864,
      sha: "expected-sha", merge_method: "squash",
    }]);
  });
}

test("preserves existing auto-merge enrollment while approving", async () => {
  const result = await run({ initial: { ...ready, autoMergeRequest: { mergeMethod: "REBASE" } } });
  expect(result.approvals).toHaveLength(1);
  expect(result.enables).toEqual([]);
  expect(result.merges).toEqual([]);
});

test("does not approve or merge an already merged or closed PR", async () => {
  for (const state of ["MERGED", "CLOSED"]) {
    const result = await run({ initial: { ...ready, state } });
    expect(result.error).toBeUndefined();
    expect(result.approvals).toEqual([]);
    expect(result.enables).toEqual([]);
    expect(result.merges).toEqual([]);
  }
});

test("rejects an event whose head is already stale before approval", async () => {
  const result = await run({ initial: { ...ready, headRefOid: "new-sha" } });
  expect(result.failures).toHaveLength(1);
  expect(result.approvals).toEqual([]);
  expect(result.enables).toEqual([]);
  expect(result.merges).toEqual([]);
});

test("does not use the merge fallback for unrelated API failures", async () => {
  const failure = Object.assign(new Error("Auto-merge is disabled"), {
    errors: [{ type: "UNPROCESSABLE", message: "Auto-merge is disabled" }],
  });
  const result = await run({ enableError: failure });
  expect(result.error).toBe(failure);
  expect(result.merges).toEqual([]);
});

test("revalidates the PR head and merge state after the status error", async () => {
  for (const latest of [
    { ...ready, headRefOid: "new-sha" },
    { ...ready, mergeStateStatus: "BLOCKED" },
    { ...ready, state: "CLOSED" },
  ]) {
    const failure = statusError("clean");
    const result = await run({ enableError: failure, latest });
    expect(result.error).toBe(failure);
    expect(result.merges).toEqual([]);
  }
});

test("succeeds when another actor merges before fallback", async () => {
  const result = await run({ enableError: statusError("clean"), latest: { ...ready, state: "MERGED" } });
  expect(result.error).toBeUndefined();
  expect(result.merges).toEqual([]);
});

test("propagates server rejection of the normal merge", async () => {
  const failure = new Error("Required check no longer passes");
  const result = await run({ enableError: statusError("clean"), mergeError: failure });
  expect(result.error).toBe(failure);
});

test("fails when the normal merge returns merged=false", async () => {
  const result = await run({ enableError: statusError("clean"), mergeResult: {
    merged: false, message: "Required review is missing",
  } });
  expect(result.failures).toEqual(["Required review is missing"]);
});
