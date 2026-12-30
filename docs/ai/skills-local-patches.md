# Local patches to vendored skills

`skills-lock.json` records the source of each vendored skill and a hash of its upstream folder, not the version: the upstream commits are below. Every edit we make to one under `.agents/skills` is listed here, so an update can re-apply it. An update overwrites the whole skill folder. Skills that are not in the lock are maintained here and are not listed.

Upstream commits: addyosmani/agent-skills `abeb209c`, obra/superpowers `522986da`, vercel-labs/agent-skills `18e8440f`, anthropics/skills `719bc4d7`. `frontend-design` is older than its pin: it was not refreshed, and its hash in the lock does not match either version.

| Skill | File | Change | Why |
| --- | --- | --- | --- |
| api-and-interface-design | SKILL.md | Idempotency sample scopes the key by `actorId`; "additive only" limited to contracts used outside the monorepo | Users must not collide on one key (#312) |
| brainstorming | SKILL.md | No `superpowers:` prefix; note and size table: a small change needs a design in chat, no document | Skills are installed without it; `implement` relies on the bounded path |
| brainstorming | visual-companion.md | Git Bash note | Windows contributors |
| browser-testing-with-devtools | SKILL.md | `chrome-devtools-mcp` pinned to `1.12.0`; warning that closing tabs keeps session cookies | No unreviewed version drives a browser (#317) |
| code-simplification | SKILL.md | Python section deleted | Not our stack |
| constraint-driven-development | SKILL.md | Repo note in Step 4; `check:fast` runs the floor guard; phase table lists our commands and what they check; Python rows deleted; pointers to skills that are not installed replaced | The bar already exists in `CONSTRAINTS.md` (#312) |
| constraint-driven-development | references/floor-guard.md | Reports a lowered or lost severity; skips Markdown for suppressions and `TODO`; looks for skips only in test files; an edited exception row is not a new one; knows the suppressions that `CONSTRAINTS.md` bans | Fixes from #312; our linters |
| deprecation-and-migration | SKILL.md | Scope note: only the database and external endpoints; pointer to `incremental-implementation` deleted | No compatibility layers inside the repo; not installed |
| doubt-driven-development | SKILL.md | No secrets or personal data to an external CLI; a failing TDD test does not replace the fresh-context review; pointers replaced; `agents/` paragraph deleted; temp file and Windows notes | Fixes from #314; not installed; no `/tmp` on Windows |
| doubt-driven-development | references/shared/orchestration-patterns.md | Note that its personas and commands are not installed; one skill name replaced | It describes the upstream repo |
| interview-me | SKILL.md | Hands off to `brainstorming` and `writing-plans`; asks where to save instead of `docs/intent/` | The upstream skills are not installed |
| performance-optimization | SKILL.md, references/optimization-patterns.md | Links go to [performance-checklist](references/performance-checklist.md); `references/shared/` deleted | One checklist per topic |
| requesting-code-review | SKILL.md | Base is `develop`; `Important` is `Major`; "Executing a plan?" paragraph deleted | Our base branch and severity levels; its skills are not installed |
| requesting-code-review | code-reviewer.md | Checks for a migration and for leftover shims; `Important` is `Major` | Our rules and severity levels |
| security-and-hardening | SKILL.md, references/hardening-patterns.md | Links go to [security-checklist](references/security-checklist.md); `references/shared/` deleted; two pointers fixed; note that input is validated with `class-validator`, not `zod` | One checklist per topic; our validation rule |
| systematic-debugging | SKILL.md | No `superpowers:` prefix; macOS signing example deleted | Not our stack |
| systematic-debugging | find-polluter.sh, root-cause-tracing.md | `pnpm` instead of `npm`; Git Bash note; an example that exists here; stops when no test file matches | Our package manager |
| test-driven-development | SKILL.md, writing-good-tests.md | `pnpm` commands; pointer to `writing-skills` deleted | Our package manager; not installed |
| vercel-react-best-practices | SKILL.md, REFERENCE.md, rules/client-swr-dedup.md, rules/client-event-listeners.md | TanStack Query notes; our hydration rules win; three links to `rules/` fixed | SWR is not used here; one source for SSR rules; the links do not resolve upstream |
| vercel-react-view-transitions | REFERENCE.md | Links to `references/` and `SKILL.md` fixed | They are relative to `references/` upstream, so they do not resolve |
| web-design-guidelines | SKILL.md | Update steps replaced with a pointer to this file | They name a zip file that only upstream has |
| writing-plans | SKILL.md | TypeScript and `pnpm` in the task template; execution steps and context no longer name skills that are not installed | Our stack |

The two checklists in `docs/ai/references/` are also adapted from addyosmani/agent-skills. When you update those skills, compare the upstream `references/shared/` copies with ours and carry over corrections.
