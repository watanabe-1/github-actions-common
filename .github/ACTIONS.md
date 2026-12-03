# Actions administration

## Dependabot PR event policy

GitHub's default event policy blocks `pull_request_target` in affected public
repositories. This repository's Dependabot caller uses that event to approve bot
PRs and enable auto-merge with a write-capable token. Its shared workflow checks
the bot identity, head and base repositories, default branch, and draft state
before acting. It only reads PR metadata and calls GitHub APIs; it must not check
out or execute PR code.

### Manual GitHub setting

This policy is managed in GitHub, not loaded from repository files. Editing or
merging this document does not change the setting.

A repository administrator can inspect the
[bot PR approval policy](https://github.com/watanabe-1/github-actions-common/settings/actions/rules/20718)
under **Settings > Actions > Policies**. Its current ID is `20718`. If it has been
deleted, inspect existing policies before creating a policy named **Allow bot PR
approval events** to avoid duplicates.

Set enforcement to **active**, allow only `pull_request_target`, and target exactly
this workflow path with no excluded paths:

- `.github/workflows/repo-dependabot-auto-merge.yml`

This is the event-receiving caller, not the reusable
`.github/workflows/dependabot-auto-merge.yml`. Other workflows are outside this
exception. The Renovate and owner approval callers currently use `pull_request`
and do not need this exception. Keep the scope exact when adding or renaming
workflows, and review changes to the caller and its shared workflow.

Save the policy in GitHub, then read it back to verify the setting. Other
applicable policies still need to permit the run; keep their protections enabled.

### API reference

List existing policies first:

```sh
gh api repos/watanabe-1/github-actions-common/actions/policies
```

Find the named policy's ID in that response and inspect its current rules
(currently `20718`):

```sh
gh api repos/watanabe-1/github-actions-common/actions/policies/20718
```

The following is a reference request body for the Actions policies API, not an
automatically applied repository configuration:

```json
{
  "name": "Allow bot PR approval events",
  "enforcement": "active",
  "conditions": {
    "workflow_path": {
      "include": [".github/workflows/repo-dependabot-auto-merge.yml"],
      "exclude": []
    }
  },
  "rules": [
    {
      "type": "restrict_action_events",
      "parameters": {
        "allowed_events": ["pull_request_target"]
      }
    }
  ]
}
```

To apply it, save the request body to a temporary JSON file outside the repository.
Use `gh api --method POST repos/watanabe-1/github-actions-common/actions/policies
--input /path/to/request.json` only if the named policy does not exist. Otherwise,
after inspecting its rules, use `gh api --method PUT
repos/watanabe-1/github-actions-common/actions/policies/POLICY_ID
--input /path/to/request.json`. Replace the example file path and policy ID with
the actual values. Read the policy back after applying and verify its name,
active enforcement, exact workflow path, and event allowlist.

### Verification, recovery, and revocation

For a blocked run, inspect **Summary > Annotations** and policy insights. An event
policy denial can produce `startup_failure` before any job or log is created.
After correcting the policy, re-run the blocked bot workflow if GitHub offers that
option. Otherwise, use a normal supported PR event rather than closing and
reopening the PR. Check that the workflow starts, the expected bot approval is
submitted, and auto-merge or the normal merge completes according to branch rules.
Non-Dependabot PRs should reach the job condition and skip approval.

Restoring approval can allow a PR to merge once all branch requirements pass.
Keep required checks and reviews in place; do not bypass branch rules to recover.

To revoke the exception, list the policies and verify the named policy's ID and
contents, then delete that policy in Settings or with `gh api --method DELETE
repos/watanabe-1/github-actions-common/actions/policies/POLICY_ID`. Check remaining
applicable policies and confirm none permits `pull_request_target` for this path,
so the default restriction applies again. Deleting the policy does not remove
existing approval reviews or cancel auto-merge already enabled on a PR.

### Repositories using the shared workflows

An event policy in this repository does not grant permission for callers in other
repositories. Administrators of affected public repositories using
`pull_request_target` must configure their own event policy for the exact path of
their caller workflow. Do not copy this repository's `repo-` path unless that is
the caller's actual filename. Only include a Renovate approval caller if it also
requires `pull_request_target`; callers using `pull_request` do not need this
exception. Review the shared workflow commit before updating a pinned reference,
and keep privileged workflows from executing PR code.

See GitHub's documentation on
[`pull_request_target` protections](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target),
[workflow execution policies](https://docs.github.com/en/actions/how-tos/administer/control-workflow-execution),
and the documentation approach in
[rpc4next PR #866](https://github.com/watanabe-1/rpc4next/pull/866).
