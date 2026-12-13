---
description: Record a captioned before/after QA video and screenshots that prove a fix or feature works, then attach them to the pull request. Use for "record a QA video", "prove it works", "QA this PR", "video evidence", "screenshots for the PR", or /qa-video.
---

# QA video and screenshots

Make a short video a reviewer can watch without reading the code: it shows the problem on the
base branch, then the same steps with the change, with a caption on every step. Take a screenshot
at every step, check them, and attach the video and the key screenshots to the pull request.

## Before recording

- Read the diff and the issue. Know exactly what a viewer should see change, and where.
- Plan the steps on paper first: where to click, what appears, which screen proves it. Keep it to
  the shortest path that shows the bug and the fix.
- Decide how to show "before" and "after" on **one** site (see below). Two sites look different and
  make the comparison weaker.

## Local site

- One local site per recording. With wp-env, give each worktree its own port
  (`WP_ENV_PORT=8901 wp-env start`) so parallel recordings don't share a database.
- Hide PHP notices so they don't cover the page: `wp config set WP_DEBUG_DISPLAY false --raw`.
- Use the project's data generator for realistic data instead of a hand-written seeder. With
  `wp-env run`, wrap commands in `sh -c '...'`, or flags like `--campaigns=2` get dropped.
- Add any QA-only code (a filter that forces a failure, for example) as a mu-plugin inside the
  site, never in the repo. Show its code on the setup card.
- Dismiss onboarding tours and notices before recording (user meta or a click), or they block clicks
  halfway through the video.
- If Docker says "all predefined address pools have been fully subnetted", run
  `docker network prune -f`, then stop idle environments if that isn't enough.

## Before and after on one site

- **PHP or other server code:** swap the code in the site's plugin folder. Check out the base branch
  detached (`git checkout -q --detach origin/develop`), or copy the base version of the changed
  files over. Wait about 6 seconds for opcache, record, swap back, and wait again.
- **Built JS or CSS:** build both versions of the changed bundle, then serve each with
  `context.route('**/build/<bundle>.js*', (r) => r.fulfill({ path }))`. Route on the context, not
  the page, so iframes get the swapped bundle too.
- Always return the checkout to the branch at the end, with a clean `git status`.

## Recording

Use [recorder.js](recorder.js) from this skill. It wraps Playwright and gives you `card`,
`caption`, `go`, `login`, `snap`, `showSelect`, `click`, `type`, `moveTo` and `finish`. Set
`QA_BASE` to the site URL and `QA_OUT` to a folder that only this recording uses, because `start()`
empties it first. Parallel recordings that share a folder overwrite each other.

The cursor:

- Every page shows a drawn mouse cursor, so a viewer can see what gets clicked. It stays above modal
  dialogs and keeps its place across page loads.
- Use `click(selector)` and `type(selector, text)` for every step the viewer should follow. They
  glide the cursor to the target, pause, show a ring on the press, and type at a person's pace.
  A plain `page.click` jumps there instead, which is fine for setup the viewer doesn't need to see.
- `moveTo(selector)` points at something without clicking, for "this is the new setting" moments.
- `login()` signs in behind the scenes, so the login screen never appears in the video. Call `go()`
  afterwards to open the first screen.
- Don't leave the cursor resting on a link: Chromium shows the link's address in the corner.
  `moveTo` an empty part of the page before a caption that holds the screen.

The video's structure:

1. **Title card:** the bug and the fix, in plain words.
2. **Setup card:** what data is on the site, plus any QA snippet as code.
3. **"Part 1: before"** card, then the steps on the base branch.
4. **"Part 2: with the change"** card, then the same steps.
5. **Result card:** what changed, and the tests that pass.

Captions:

- Every step gets one. A frame with no caption gives the viewer no context.
- Plain language a non-developer can follow. Say what is on screen and why it matters.
- About 3 words a second, at least 4 seconds each. `recorder.js` times them for you.
- They sit in the browser's top layer (a `popover` element), so modal backdrops can't blur them.

Voice-over (optional):

- Set `QA_VOICE=kokoro:af_heart` to have every caption and card read aloud by Kokoro, an
  open-source voice model (Apache 2.0) that runs on this machine. `finish()` mixes the voice into
  the `.webm` as an audio track with ffmpeg.
  - Nothing leaves the machine, so it's safe for private recordings.
  - `QA_VOICE=Samantha` (any macOS voice) also works, but sounds robotic.
- One-time setup:

  ```sh
  brew install ffmpeg espeak-ng uv
  mkdir -p ~/.local/share/kokoro && cd ~/.local/share/kokoro
  uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python kokoro soundfile pip
  .venv/bin/python -m spacy download en_core_web_sm
  ```

- How the timing works:
  - The model loads once, before the video starts.
  - Each caption shows first, and its voice is placed at that moment.
  - The screen holds for the speech plus 0.3 s, so don't pad scripts with fixed `sleep()` calls.
  - Do slow setup (code swaps, seeding, opcache waits) before the video starts or while a card is up.
- Write captions to be heard:
  - Short, plain sentences.
  - Spell out symbols, and keep URLs and code on screen, not in the caption.
  - Acronyms are spelled out for the voice only (`pronounce()` in recorder.js): "give-qa" becomes
    "give Q.A.", "E2E" becomes "E.2.E.". Use dots, not spaces: a lone "A" before a word is read as
    the article. Add a term to `SPOKEN` or `SAY_AS_WORD` when the voice gets one wrong.
  - Keep cards under about 12 seconds of speech.
- Check the result:
  - `ffprobe` should list an `opus` audio stream.
  - A frame taken just before each voice onset (`silencedetect`) should already show its caption.

Things a browser recording can't show directly:

- An open native `<select>`. Use `showSelect(selector)` to expand it into a list on the page.
- An email. Show the email settings preview, or catch the message with a `pre_wp_mail` filter in a
  QA mu-plugin and display it.

## Check before handing over

- Read every screenshot in `QA_OUT/shots/` and confirm it shows what its caption says. Re-record
  any step that doesn't. A wrong frame is worse than no video.
- Watch for login screens, error pages, spinners, or a step captured before the page finished
  loading.

## Files

Save to `~/Downloads`:

- `<project>-pr-<number>-<topic>-qa.webm`
- `<project>-pr-<number>-<topic>-before.png` and `-after.png`: the one or two frames that prove
  the change. Add a suffix such as `-after-donor-wall.png` when there are more.

If the PR doesn't exist yet, record first and rename the files once it does.

## Attach to the pull request

GitHub's CLI uploads attachments (gh 2.101 and later). Run it from inside the repository:

```sh
gh pr edit <number> \
  --attach "$HOME/Downloads/<project>-pr-<number>-<topic>-qa.webm" \
  --attach "$HOME/Downloads/<project>-pr-<number>-<topic>-before.png#Before (develop)" \
  --attach "$HOME/Downloads/<project>-pr-<number>-<topic>-after.png#After (this PR)"
```

- `#alt text` works on images only. A video with alt text fails with "cannot set alt text on video".
- Read the body first (`gh pr view <number> --json body`). If the files are already there, don't
  upload them again.
- `--attach` appends to the end of the body. Then move the attachments into this layout, placed
  above any bot summary (CodeRabbit and similar):

```markdown
## DEMO

https://github.com/user-attachments/assets/<video>

### BEFORE

![Before (develop)](https://github.com/user-attachments/assets/<image>)

### AFTER

![After (this PR)](https://github.com/user-attachments/assets/<image>)
```

A bare video URL on its own line plays inline. Write the body back with
`gh pr edit <number> --body-file <file>`.

## Clean up

- Put back anything you changed on the site for the recording (site language, deleted options,
  QA mu-plugins), or note it if the site is throwaway.
- Stop the environment unless someone still needs it.
- Report the PR link, the file paths, and anything surprising you saw while recording. Recording
  often turns up bugs that already exist on the base branch. Name them separately from the change.
