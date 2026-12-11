---
description: Work a batch of GiveWP security tickets (Linear SVUL-*) end to end without public PRs - triage, cut a patch release branch, fix each ticket in its own worktree with a subagent, record private QA videos, post Ready for review comments in Linear with diff links and media, and run CI on the branches. Use for "SVUL", "security tickets", "work through the SVULs", "security release", or /svul.
---

# SVUL batch

Security fixes ship without public pull requests. The repos are public, so git history is readable
before the fix reaches users. Review happens privately: the branch, a diff link and the evidence go
into the Linear ticket. This skill covers the whole run, from the Linear view to green CI.

Read the ticket and the code before planning anything. Never put the attack narrative in anything
committed: no exploit details in commits, comments, changelog entries or branch names.

## 1. Triage

- Fetch the Linear view the user gives (`list_issues` with `customView`). Read every open ticket in
  full with `get_issue` and `list_comments`.
- Split them by repository. Core tickets go into one core release. Add-on tickets (Recurring,
  Form Field Manager, Stripe, Tributes, PDF Receipts, gateways) ship from their own repos.
- Watch for mislabels: a ticket tagged "Give Core" can live in an add-on.
- Rank by:
  - who can do it: unauthenticated beats logged-in, which beats admin-only;
  - whether it's being exploited right now;
  - whether a reporter's disclosure clock is running (Patchstack and similar);
  - due date;
  - size.

  Small urgent fixes go first. A large change, such as encryption with a migration, starts early
  but must not hold up the small ones.
- Flag tickets that need a product decision (anything that changes what a public route returns)
  and tickets that need a server-side change.
- Check `_notes/` for existing plans before starting.

## 2. Release branch

- Patch releases come from `master` so unreleased `develop` work stays out. Name the branch after
  the last release plus one patch digit, e.g. `release/4.21.0.1` cut from tag `4.21.0`. Check
  earlier `release/*` branches for the pattern.
- Confirm with the user, then push it.
- Add-ons have their own release history. Don't invent a branch name there; ask.

## 3. One worktree and one agent per ticket

Create worktrees yourself before spawning agents, so they can't race:

```sh
git worktree add .claude/worktrees/svul-<n> -b fix/SVUL-<n> release/<x.y.z.1>   # core
git worktree add ../../<addon>-svul-<n> -b fix/SVUL-<n> <latest-tag>          # add-on, outside the repo
```

Copy any gitignored plan from `_notes/` into the worktree's `_notes/`. Check that `_notes` is
ignored in that repo before creating it; add-on repos may not ignore it.

Spawn one background agent per ticket. Each brief carries:

- **Scope:** the worktree path and branch, the ticket ID (agents read it with the Linear tools),
  and a short summary as a fallback.
- **Fix:** the narrowest fix, at the root cause where all callers route through. Read the repo's
  AGENTS.md and the relevant `docs/architecture/` file first.
- **Keep scope narrow:** anything the diff didn't cause and the ticket doesn't need gets its own
  Linear ticket, never a fix on this branch. That includes older bugs, sibling gaps and other
  gateways. Reviewers list them under "Separate issues for Linear".
- **Protect the donation flow above all:**
  - Nothing a fix adds may throw, fatal or block a donation, a renewal or a webhook.
  - Catch failures and fall back to the old safe behaviour.
  - Never write a value that can't be read back.
  - The report lists every way the change could stop a donation, and how each one is handled.
- **Repo rules:**
  - `@since TBD` docblocks on everything new or changed.
  - Code comments describe the code, never the change. No ticket IDs, no em dashes.
  - PHP 7.4 compatible.
- **Tests:**
  - PHPUnit next to the existing tests; E2E only when PHPUnit can't cover it.
  - Run them only in wp-env: `npm run env:test:start` (auto-port), then
    `npm run test:php:serial -- --filter X`.
  - Copy `vendor/`, `node_modules/` and `build/` from the main checkout with `cp -Rc` when it's on
    the same commit.
  - Stop the wp-env instances when done.
- **Changelog:** `changelog/<descriptive-name>.yaml` with `type: security`, one outcome sentence,
  no ticket ID in the filename.
- **Commits:** a single line with an ordinary prefix (`Fix:`, `Tests:`, `Chore:`) and neutral
  wording that reads like any other fix, e.g. `Fix: apply subscription module route settings in
  gateway routes`.
  - Never `Security:`, and never words like security, vulnerability, exploit, bypass,
    unauthenticated or attacker. People watching the public repo read commit subjects.
  - Only the co-author trailer. Never a bare `@since`.
- **Hands off:** no pushing, no PR, no Linear edits, and no external review services.
- **Gaps:** if a sibling repo matters (gateway add-ons, give-stripe), clone it from `impress-org`
  on GitHub (`gh repo clone impress-org/<repo>` into the scratchpad). Never write "not checked
  locally".
- **Self-review loop:** re-read the full diff, grep every caller and every other entry point, try
  to bypass the fix, check add-on compatibility, and sweep for ticket IDs and exploit wording.
  Fix, rerun, and repeat until a full pass finds nothing.
- **Final report:** starts with `STATUS: READY FOR HUMAN REVIEW` or `STATUS: BLOCKED: <reason>`.
  Then commits, files, tests with exact commands and counts, what self-review found, risks, and
  non-technical QA steps.

When an agent reports, read its diff yourself before passing on "ready". Relay decisions it raises
to the user. A related gap it finds gets its own ticket, written with the `linear-ticket` skill.

For a large or risky change (new storage, crypto, migrations, anything on the donation path), get a
second opinion from a fresh read-only agent. It must not be the one that wrote the code.

- **Design questions** (which hook, a migration or not): ask it to weigh existing customers, new
  customers and the long term, citing file:line.
- **Before review:** a full code review of the branch diff, with findings ranked as blocker,
  should-fix or nit, each with a failure scenario. Send the fixes back to the author agent.
- **Sibling products:** check them for the same fix (e.g. LearnDash in
  `stellarwp/learndash-core`). They often solved the same trigger or migration question.

## 4. Docker

Several agents running wp-env at once exhaust Docker memory, and the full suite gets killed with
exit 137.

- Stop stale wp-envs from finished worktrees with `docker compose -p <project> stop`. Leave alone
  any stack the user didn't create for this run (Lando, other services, the main checkout's envs).
- Accept that the full suite may only finish in CI (section 7).

## 5. QA video per ticket

Use the `qa-video` skill, with these overrides:

- **Local only.** The before half shows the problem working, so never attach it to GitHub. It goes
  to Linear in step 6.
- **Narrated:** record with `QA_VOICE=kokoro:af_heart`, the open-source voice that runs locally,
  so caption text never leaves the machine. Write captions to be spoken: no version numbers,
  symbols, URLs or code. Do setup and code swaps before recording or while a card is on screen.
- **Files:** `~/Downloads/give-svul-<n>-<topic>-qa.webm`, `-before.png` and `-after.png`.
- **A recording folder of its own** for each agent (`scratchpad/svul-<n>-qa/`). Agents sharing a
  `QA_OUT` folder overwrite each other's video. Check the final video's checksum against the agent's
  own folder.
- **Ports:** each agent uses its own dev site, started with `WP_ENV_PORT` set to a port checked
  free with `lsof`, because `--auto-port` collides when agents start together. After a restart,
  set `WP_DEBUG_DISPLAY` to false again, or PHP notices cover the admin pages.
- **External services:** fake them in a site mu-plugin (Stripe HTTP client, `pre_http_request` for
  givewp.com). Never use real keys, and never call a real external service.
- **Before and after:** copy the base version of the changed files over the branch
  (`git show <base>:<path> > <path>`), record, then run `git checkout -- <paths>`. End with
  `git status` clean.

Read the before and after screenshots yourself before uploading.

## 6. Ready for review in Linear

For each ticket:

1. Push the branch: `git push -u origin fix/SVUL-<n>`.
2. Upload the video and both screenshots with `prepare_file_upload`, then PUT each file within 60
   seconds, one file at a time. Use [upload.sh](upload.sh):
   `upload.sh <file> <content-type> <signed-url>`.
3. Post one comment (`save_comment`):

```markdown
**Ready for review**

Branch: `fix/SVUL-<n>` (based on `<base>`, commit `<sha>`). Merge into `<base>` after review. No public PR.

Diff: [<base>...fix/SVUL-<n>](https://github.com/impress-org/<repo>/compare/<base>...fix/SVUL-<n>)

**What changed**

* Bullets for engineers: classes, functions, why the fix sits where it does.

**What to look for**

* Decisions, risks, real-world checks the tests can't prove, and existing bugs found along the way.

**How to QA**

Numbered steps a QA person can follow without the code: the screen, the action, what they should
see. Cover the normal flows that must keep working, real-gateway or real-key checks the tests
can't do, and the refused case. Start from the ticket's "How to check".

**Tests**

New tests, how many fail on the base, suites run and counts.

**CI**

* [WordPress Tests](<run url>): pass.
* [Static Analysis](<run url>), [PHP Compatibility](<run url>), [Plugin Check](<run url>): pass.
* [E2E Tests](<run url>): pass, or the runner error with a link to the control run.

**QA video** (narrated)

One paragraph: what the before and after show, and what was faked.

[<video file>](<assetUrl>)

**Before**

![Before (<base version>)](<assetUrl>)

**After**

![After (fix/SVUL-<n>)](<assetUrl>)
```

Use the plain `assetUrl` from `prepare_file_upload`; Linear signs it. To change a comment, send the
whole body again with `save_comment` and the comment `id`.

## 7. CI on the branches

There are no PRs, so trigger the workflows by hand on each pushed branch (core):

```sh
for w in wordpress.yml tests-e2e.yml static-analysis.yml php-compatibility.yml; do
  gh workflow run $w --ref fix/SVUL-<n>
done
gh workflow run plugin-check.yml --ref fix/SVUL-<n> -f head-ref=fix/SVUL-<n> -f base-ref=<release branch>
```

- Add-ons: check `.github/workflows/`. give-recurring's Unit Tests already run on push.
- Wait for every run in the background (`gh run list --branch fix/SVUL-<n> --event workflow_dispatch`),
  not by polling in the foreground.
- Add the results to each Linear comment.
- Fix a red run on the branch with another neutral one-line commit, push, and run again.
- A runner error such as "Cannot connect to the Docker daemon" isn't the change's fault. Re-run
  only the failed jobs with `gh run rerun <id> --failed`, and stagger the reruns.
- If the rerun fails the same way, dispatch the same workflow on the release branch as a control
  run. Link that control run in the comment to show the failure isn't the change.
- Results still apply after a message-only rewrite (same tree). Check with `git diff <old> <new>`.

## 8. Close out

- Tell the user what's left:
  - tickets waiting on product sign-off or a server change;
  - real-key or real-server checks only the user can run;
  - new follow-up tickets.
- Merging into the release branch happens after a human review. Don't merge.
- Clean up worktrees and wp-envs once the branches are merged.
