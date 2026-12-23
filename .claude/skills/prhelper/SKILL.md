---
name: prhelper
description: Automates creating or updating a GitHub Pull Request using .github/pull_request_template.md. Triggers when the user or another skill invokes /prhelper (or [/prhelper.md], or /prhelper update <PR link>) or asks to "open/create/update a PR/pull request". Do NOT trigger for reviewing PRs or general PR questions.
---

# Purpose & Triggers
Creates a formatted GitHub Pull Request for the work completed in the current session.
Triggers when:
1. Direct invocation by user or another skill: `[/prhelper.md]`, `/prhelper`, e.g., `[/prhelper.md] Open/create PR/pull request.`, or `/prhelper update <PR link>` to update an existing PR.
2. Keyword match in a single prompt: `{create, open, make, update}` + `{PR, pull request}`, e.g., `"Now from what we have done open PR"` or `"Now create me a pull request"`.

# Execution Workflow (Strict Sequential Order)

## Step 1: Lightweight Context & Git Inspection (DO NOT RUN TESTS YET)
1. **Analyze Conversation & Plan:** Review the current session history, implementation plan (if stated), Notion task details, and any verification checks (`pnpm test`, `pnpm lint`, `pnpm typecheck`) that were *already* executed in this conversation. **Do NOT execute new test/lint runs during Step 1.**
2. **Inspect Git State Automatically:**
   - Run `git status` and `git branch --show-current` to identify the active branch. If it is `develop`, `main`, `staging` or empty (detached HEAD), **STOP**, ask the user for a branch name with one of the prefixes from `docs/ai/workflow.md`, and switch to it with `git switch -c <name>` before going on.
   - Run `git remote get-url origin` to identify the repository.
   - Run `git log origin/develop..HEAD --oneline` and `git diff --stat origin/develop...HEAD` for a first look at the changes. Read the full diff only once, in Step 3, after the base is settled.
   - Run `gh pr list --head <current_branch> --state open --json number,url` (use the GitHub MCP tool if `gh` is unavailable); closed or merged PRs do not count. If the user invoked `/prhelper update <PR link>`, work in **update mode** (same steps; Step 5 edits the existing PR instead of creating one) and require the supplied link to be one of the open PRs returned by this lookup (same repository and PR number), otherwise **STOP** and ask. If an open PR for this branch exists and the user did not ask to update, **STOP** and ask whether to update it. If `update` was requested but no open PR exists, **STOP** and ask.
   - In update mode, read the current PR body and base now: `gh pr view <PR number or link> --json body,baseRefName` (Step 3 uses the base and the existing media, Step 4 preserves parts of the body).
   - Read `.github/pull_request_template.md` from the repository root. If it is missing, **STOP** and ask the user.

## Step 2: Missing Information Gate (MANDATORY HARD STOP)
Required fields:
- `Notion task code` (e.g., `BOP-69`, `OP-241`) — take it from the Notion page (see below) or the conversation, but **never guess**.
- `Notion task link` (full `https://...notion...` URL).
- `Notion task title` (exact original title from Notion).
- `GitHub branch with commits` (if cannot be resolved from local git state).

**Auto-resolve from Notion first:** if a Notion task link is given and the Notion MCP is connected, take the page ID: the `p=` query parameter if present (links copied from a side peek, where the path holds the database or dashboard ID), otherwise the last 32 hex chars of the URL path; ignore `source=` and `v=`. Then call `retrieve-a-page`. Read the formula property `ID` (named `Ticket Code` in older databases) as the task code, and `Task name` (title) as the exact title. If neither name exists, use the only formula property whose value looks like `PREFIX-123`. If the MCP is unavailable, the call fails, or a value is empty, do not guess: treat those fields as missing and continue to the stop rule below.

**CRITICAL STOP RULE:**
If ANY required field (such as `Notion task link` or `Notion task title`) is missing:
1. **IMMEDIATELY STOP EXECUTION.**
2. **DO NOT** run `pnpm lint`, `pnpm typecheck`, or `pnpm test` yet.
3. **DO NOT** generate a placeholder PR draft yet.
4. Flag the missing fields as `not stated` and ask the user directly, in a short, focused message, for ONLY the missing values.
5. **WAIT for the user's reply before proceeding to Step 3.**

## Step 3: Base Branch & Stash/Stacked PR Check (MANDATORY HARD STOP IF NOT DEVELOP)
1. Fetch latest remote refs (`git fetch origin`). **In update mode**, keep the PR's current base (`baseRefName`) unless the user asked to change it: skip the related-branch search and the questions in item 3, read the log and full diff against that base with the commands at the end of item 3, then do item 4. Otherwise `develop` may have moved on since the branch was created, so do not require `origin/develop` to be an ancestor of `HEAD`. Look for related branches: every remote branch other than `origin/develop` and this branch that shares unmerged history with `HEAD`, meaning `git merge-base origin/<branch> HEAD` returns a commit that is not an ancestor of `origin/develop` (`git merge-base --is-ancestor <commit> origin/develop`). This also finds a parent that gained commits after this branch was cut. Do not try to tell parents from children: Git cannot distinguish "that branch is my child" from "I am its child and have no commits of my own yet". If no related branch is found, the branch is directly off `develop`. If any is found, treat it as stacked.
2. **If branched directly off `develop`:** Set target base branch = `develop`, read the full diff once with `git diff origin/develop...HEAD -- . ':!pnpm-lock.yaml' ':!GEMINI.md' ':!.claude/skills'` (generated files would only add noise and bogus Key Changes), then do item 4 below.
3. **If NOT based directly on `develop` (related branches detected):**
   - **IMMEDIATELY STOP EXECUTION.**
   - Ask the user directly in chat to confirm, naming every related branch and marking a branch whose tip is ahead of `HEAD` (`git merge-base --is-ancestor HEAD origin/<branch>` succeeds and the tips differ) as "possibly a child":
     - Is this a **stash / stacked PR**?
     - Which target base branch should the PR point to (the parent feature branch or `develop`)?
     - Should it be opened as a Draft PR?
   - **WAIT for confirmation before proceeding to Step 4.**
   - After confirmation, fetch the selected base, run `git log origin/<base>..HEAD --oneline`, and read the full diff once with `git diff origin/<base>...HEAD -- . ':!pnpm-lock.yaml' ':!GEMINI.md' ':!.claude/skills'`, so the PR body describes only this branch's own commits.
4. **Visual evidence (after the full diff is read):** if the diff changes visible UI appearance or interaction (judge the actual behavior change, not file extensions), screenshot or video links are required. In update mode, media already in the current body's Screenshots section counts. Otherwise ask the user for GitHub-hosted links and **WAIT**; a file attached in chat is not a GitHub-hosted URL. Step 4 covers the files-only and no-media cases.

## Step 4: Format PR Title & Body

### Language Rule
Write the PR Title and Body in **English**. Keep the Notion task title inside the markdown link in its **exact original language** (e.g., Ukrainian or English) as written in Notion.

### PR Title Format
`{Notion task code}: {small description of changes}`
- Lowercase description after the colon, imperative mood, concise (~50–70 chars).
- **Example:** `BOP-69: align ContactTags text vertically with icons`

### PR Body Rules (`.github/pull_request_template.md`)
Follow the template's structure. The repository's title and description criteria are defined once, in the "PR title and description" section of `docs/ai/workflow.md`; the rules below add only what this skill needs.
1. **Notion Task:** Must be at the very top:
   `- Link: [{Notion task code}: {Notion Task Title}]({Notion task link})` (escape any `[` or `]` in the title with a backslash so the link does not break).
2. **Description:**
   - Opening summary sentence explaining the root cause and fix/feature.
   - `### Key Changes`: Bulleted breakdown per modified file with exact class/component/test details.
   - `### Review Considerations & Verification`: Exact commands and results of the verification pipeline run during the session. **CRITICAL:** Never invent test counts or results. For every diff, including docs-only, markdown and skill-only diffs, run the commands in the code block of the "Verification pipeline" section of `docs/ai/workflow.md`, plus `build-storybook` when `packages/ui` is touched, now (only after Steps 2 & 3 are resolved). Report the real results; if a check fails, **STOP** and tell the user instead of opening the PR. Re-run them only if file contents changed after they ran (for example, the pre-commit hook reformatted a file); committing already checked files does not need a re-run. Write `not run` only for a check the user explicitly told you to skip.
   - `### Screenshots / Video`: For visual changes, put the links collected in Step 3. If the user only has files (`gh` cannot upload media into a PR body), open the PR as a Draft with this section marked `pending` and ask them to drag the media into the PR on GitHub. If the user has none, keep creation stopped and explain that the evidence is still required; open the PR only after an explicit "open anyway" from the user, writing `not provided` in this section. An empty placeholder or a promise to add media later does not count. For docs-only, test-only and non-visual backend or tooling changes write `N/A`.
3. **Type of Change:** Check `[x]` for all applicable categories (`feat`, `fix`, `style`, `refactor`, `chore`). Multiple selections are allowed.
4. **Pre-merge Checklist:** Check `[x] I have conducted a self-review of my code and verified the diff` ONLY after verifying `git diff`.
5. **Update mode:** read the current body first (`gh pr view <PR number or link> --json body`). Keep its `### Screenshots / Video` section (media the user attached on GitHub) unless the user supplied new links, and keep every `<!-- ... -->` auto-generated block (for example CodeRabbit's) exactly as it is. Rewrite only the Notion Task, Description, Type of Change and Pre-merge Checklist parts.

### Reference Example (Gold Standard Output)
**Title:**
`BOP-69: align ContactTags text vertically with icons`

**Body:**
```markdown
## Notion Task

- Link: [BOP-69: З’їхав текст на відгуку](https://app.notion.com/p/405f8cf15c6180adaa4edcbf318acf4b?v=7ebf8cf15c61822fb1d4883482accce9&source=copy_link)

## Description

Fixes the vertical optical alignment of contact text inside `ContactTags` pills where email and phone/handle strings sat visually lower than the adjacent centered 12×12px icons.

### Key Changes
- **`ContactTags.module.scss`**:
  - Increased `.contactTag` line-height from `1` to `1.25` for optical alignment.
  - Added `.contactText` class with `min-width: 0`, `overflow-wrap: anywhere`, and `line-height: inherit`.
- **`ContactTags.tsx`**:
  - Wrapped `{email}` and `{contact}` text nodes in dedicated `<span className={styles.contactText}>` elements.
- **`ContactTags.test.tsx`**:
  - Added unit test asserting that contact text is wrapped within the span without regressions to titles or accessibility attributes.

### Review Considerations & Verification
- **Linters:** `pnpm lint` and `pnpm lint:style` (0 errors, 0 warnings).
- **Typecheck:** `pnpm typecheck` (clean exit code 0).
- **Unit Tests:** `pnpm test` (all tasks passed, including `ContactTags` <n>/<n> and `ApplicantsModal` <n>/<n>).
- **Build:** `pnpm build` and `pnpm --filter @universe/ui build-storybook` (both exit code 0).
- **Prettier:** `pnpm exec prettier --check` on the changed files (clean).

### Screenshots / Video

- Before: ![Before](https://github.com/user-attachments/assets/<before-id>)
- After: ![After](https://github.com/user-attachments/assets/<after-id>)

## Type of Change

- [ ] `feat`: new feature
- [x] `fix`: bug fix
- [x] `style`: UI / styling changes
- [ ] `refactor`: code optimization / refactoring
- [ ] `chore`: dependencies, CI/CD, or documentation update

## Pre-merge Checklist

- [x] I have conducted a self-review of my code and verified the diff
```

## Step 5: Push Verification & PR Creation (Strictly via `--body-file`)
1. Ensure the branch is on `origin`: compare `git ls-remote origin <current_branch>` with `git rev-parse HEAD`. If they match and this task has no uncommitted changes, continue; ignore unrelated untracked or modified files. Otherwise:
   - If this task has uncommitted changes, stage only its files by path (never `git add -A` or `git add .`, which pick up unrelated untracked files) and show `git diff --cached --stat`.
   - Commit only after the user approves. Then re-read the selected-base diff, repeat the visual-evidence check (Step 3, item 4), refresh the PR body, and re-run the verification pipeline if the re-run rule in Step 4 requires it.
   - **Do not push yourself.** Every push runs the interactive Grip pre-push quiz, which `docs/ai/workflow.md` (Hooks) hands to the human. If the remote tip differs from `HEAD`, ask the user to run `git push -u origin <current_branch>`, wait, and continue only once `git ls-remote origin <current_branch>` shows the new tip. Never start a second push, retry, or bypass the hook.
   - **Never force-push or merge.**
2. **STRICT RULE — NEVER use inline `--body "..."`:** Passing multi-line Markdown with backticks via CLI strings in PowerShell/cmd/bash corrupts formatting and interprets `\t`, `\f`, `\b`, `\a` as control characters.
3. Write the formatted PR body to a new, uniquely named temporary UTF-8 file **outside the repository** (the session scratchpad or the OS temp directory) using your native file-writing tool (never via shell `echo`), so it can never be staged and never overwrites an existing file.
4. Create the Pull Request using `--body-file` with the absolute path of that file; add `--draft` if the user asked for a Draft PR in Step 3 or Step 4 requires one (Screenshots / Video marked `pending`):
   ```bash
   gh pr create --base <base_branch> --head <current_branch> --title "<title>" --body-file <absolute_path_to_body_file>
   ```
   In **update mode**, before editing, run `gh pr view <PR number or link> --json isDraft`. If the PR is ready for review (`isDraft` is false) and the new body leaves the Screenshots section `pending`, **STOP** and ask the user to convert it to Draft (`gh pr ready <PR> --undo`) or confirm it should stay ready; do not change the PR state yourself. Then run `gh pr edit <PR number or link> --title "<title>" --body-file <absolute_path_to_body_file>` instead of `gh pr create`; add `--base <base_branch>` only if the user asked to change the base.
   *(If `gh` CLI is unavailable or unauthenticated anywhere in this workflow, use the configured GitHub MCP tool).*
5. Immediately delete the temporary body file you created after the PR is created or updated.
6. Verify the PR body with `gh pr view <PR number or link> --json body` (the PR you just created or updated), or with the same tool that created the PR if `gh` was unavailable, to confirm Markdown backticks, headers, and checkboxes rendered cleanly.

## Step 6: Output Format
Output one final line containing the created PR URL; only when the PR still needs something from the user (for example media for a `pending` section), add one more line saying what:
`Opened PR: {Link to created PR}` (in update mode: `Updated PR: {Link to updated PR}`)

**Example:**
`Opened PR: https://github.com/Karazin-UniVerse/uni-verse/pull/325`
