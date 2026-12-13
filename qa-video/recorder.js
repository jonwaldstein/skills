/*
 * Small Playwright helper for captioned QA recordings. Copy or require it from a recording script.
 *
 *   QA_BASE=http://localhost:8888 QA_OUT=./qa node record.js
 *
 * QA_BASE    site URL (default http://localhost:8888)
 * QA_OUT     working folder for this recording's video and screenshots; use one folder per recording,
 *            because start() empties it first
 * QA_REPO    optional git checkout that checkout() swaps between refs
 * QA_VOICE   optional voice: "kokoro:af_heart" (open-source Kokoro model) or a macOS voice name such as
 *            "Samantha" ("1" for the system voice). Captions and cards are read aloud and mixed into the
 *            video with ffmpeg. Everything stays on this machine.
 */
const fs = require('fs');
const path = require('path');
const { execSync, execFileSync, spawn } = require('child_process');

const { chromium } = require(require.resolve('playwright', { paths: [process.cwd(), __dirname] }));

const BASE = process.env.QA_BASE || 'http://localhost:8888';
const OUT = path.resolve(process.env.QA_OUT || './qa-recording');
const REPO = process.env.QA_REPO;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readMs = (text) => Math.max(4000, (text.split(/\s+/).length / 3) * 1000);
const VOICE = process.env.QA_VOICE;

const KOKORO = VOICE && VOICE.startsWith('kokoro:');

/*
 * Kokoro runs as one long-lived process, so the model loads once instead of for every caption. Requests are
 * answered in order, one line each.
 */
let kokoro;
function kokoroSpeak(text, file) {
    if (!kokoro) {
        const python = process.env.QA_KOKORO_PYTHON || path.join(process.env.HOME, '.local/share/kokoro/.venv/bin/python');
        const proc = spawn(python, [path.join(__dirname, 'kokoro-tts.py'), '--serve'], { stdio: ['pipe', 'pipe', 'ignore'] });
        const waiting = [];
        require('readline').createInterface({ input: proc.stdout }).on('line', (line) => {
            const done = waiting.shift();
            if (done) line === 'ok' ? done.resolve() : done.reject(new Error(`Kokoro: ${line}`));
        });
        kokoro = { proc, waiting };
    }
    return new Promise((resolve, reject) => {
        kokoro.waiting.push({ resolve, reject });
        kokoro.proc.stdin.write(JSON.stringify({ voice: VOICE.slice(7), out: file, text }) + '\n');
    });
}

/*
 * Speak `text` into an audio file and return its length in milliseconds. QA_VOICE=kokoro:<voice> uses the
 * Kokoro model through QA_KOKORO_PYTHON (default ~/.local/share/kokoro/.venv/bin/python); any other value is a
 * macOS `say` voice.
 */
/*
 * Captions stay as written; the voice hears letters spelled out. Voice models read a short all-caps or
 * lowercase-code token as a word ("give-qa" as "give kaa", "E2E" as "eetwee"), so acronyms become
 * dotted letters ("Q.A."). Spaced letters fail: a lone "A" before a word is read as the article. SAY_AS_WORD keeps the ones people do say as words, and SPOKEN adds whole-term fixes.
 */
const SAY_AS_WORD = new Set(['JSON', 'YAML', 'NASA', 'OK', 'SOFT']);
const SPOKEN = { 'give-qa': 'give Q.A.', 'wp-env': 'W.P. env', 'WP-CLI': 'W.P. C.L.I.', npm: 'N.P.M.', npx: 'N.P.X.', gh: 'G.H.' };
const SPELLED = ['qa', 'e2e', 'wp', 'cli', 'php', 'ui', 'url', 'api', 'ci', 'pr', 'sql', 'svn'];
const spell = (token) => token.toUpperCase().split('').join('.') + '.';
function pronounce(text) {
    let out = text;
    for (const [term, said] of Object.entries(SPOKEN)) {
        out = out.replace(new RegExp(`(?<![\\w-])${term.replace(/[-]/g, '\\-')}(?![\\w-])`, 'g'), said);
    }
    out = out.replace(new RegExp(`\\b(${SPELLED.join('|')})\\b`, 'gi'), (m) => spell(m));
    return out.replace(/\b[A-Z][A-Z0-9]{1,4}s?\b/g, (m) => {
        const plural = m.length > 2 && m.endsWith('s') && m.slice(0, -1) === m.slice(0, -1).toUpperCase();
        const core = plural ? m.slice(0, -1) : m;
        return SAY_AS_WORD.has(core) ? m : spell(core) + (plural ? "'s" : '');
    });
}

async function speak(text, file) {
    text = pronounce(text);
    if (KOKORO) {
        await kokoroSpeak(text, file);
    } else {
        execFileSync('say', [...(VOICE !== '1' ? ['-v', VOICE] : []), '-o', file, text]);
    }
    const seconds = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
    return Math.ceil(parseFloat(seconds) * 1000);
}

/* Swap the code under test, then wait for PHP opcache to notice. */
async function checkout(ref, waitMs = 6000) {
    if (!REPO) throw new Error('Set QA_REPO to use checkout()');
    execSync(`git -C ${JSON.stringify(REPO)} checkout -q --detach ${ref}`);
    await sleep(waitMs);
}

/*
 * A visible mouse cursor, so a viewer can follow what is clicked. It lives in the top layer like the
 * captions, follows mouse events, keeps its place across page loads, and shows a ring on each press.
 */
const CURSOR_SCRIPT = `(() => {
    if (window.top !== window) return;
    let saved = null;
    try { saved = JSON.parse(sessionStorage.getItem('qa-cursor') || 'null'); } catch (e) {}
    let el;
    const raise = () => {
        try { el.hidePopover(); el.showPopover(); } catch (e) {}
    };
    const place = (x, y) => {
        if (!el) return;
        el.style.transform = 'translate(' + x + 'px,' + y + 'px)';
        try { sessionStorage.setItem('qa-cursor', JSON.stringify([x, y])); } catch (e) {}
        if (document.querySelector(':modal')) raise();
    };
    const install = () => {
        el = document.createElement('div');
        el.id = 'qa-cursor';
        el.setAttribute('popover', 'manual');
        el.style.cssText = 'position:fixed;inset:auto;left:0;top:0;margin:0;padding:0;border:0;background:none;overflow:visible;' +
            'width:24px;height:24px;pointer-events:none;transition:none';
        el.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" style="filter:drop-shadow(0 1px 2px rgba(0,0,0,.4))">' +
            '<path d="M3 2 L3 19 L7.5 14.8 L10.6 21.5 L13.4 20.3 L10.4 13.7 L16.5 13.7 Z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
        document.documentElement.appendChild(el);
        raise();
        if (saved) place(saved[0], saved[1]); else place(innerWidth * 0.55, innerHeight * 0.45);
    };
    window.__qaCursor = place;
    window.__qaCursorPress = () => {
        if (!el) return;
        const ring = document.createElement('div');
        ring.setAttribute('popover', 'manual');
        const box = el.style.transform.match(/-?[0-9.]+/g) || [0, 0];
        ring.style.cssText = 'position:fixed;inset:auto;left:' + (box[0] - 14) + 'px;top:' + (box[1] - 14) + 'px;width:28px;height:28px;margin:0;padding:0;' +
            'border:3px solid rgba(255,140,0,.9);border-radius:50%;background:rgba(255,140,0,.18);pointer-events:none;transition:transform .35s ease-out,opacity .35s ease-out';
        document.documentElement.appendChild(ring);
        try { ring.showPopover(); } catch (e) {}
        raise();
        requestAnimationFrame(() => { ring.style.transform = 'scale(1.8)'; ring.style.opacity = '0'; });
        setTimeout(() => ring.remove(), 450);
    };
    addEventListener('mousemove', (event) => place(event.clientX, event.clientY), true);
    if (document.documentElement) install(); else addEventListener('DOMContentLoaded', install);
})();`;

async function start({ width = 1280, height = 800 } = {}) {
    fs.rmSync(OUT, { recursive: true, force: true });
    fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true });

    /* Load the voice model before the video starts, so the recording doesn't open on a pause. */
    if (KOKORO) {
        fs.mkdirSync(path.join(OUT, 'audio'), { recursive: true });
        await kokoroSpeak('Ready.', path.join(OUT, 'audio', 'warmup.wav'));
    }

    const browser = await chromium.launch();
    const context = await browser.newContext({
        viewport: { width, height },
        recordVideo: { dir: path.join(OUT, 'video'), size: { width, height } },
    });
    await context.addInitScript(CURSOR_SCRIPT);
    const page = await context.newPage();
    const startedAt = Date.now();
    const cues = [];
    let shot = 0;

    /*
     * Speak a caption that is already on screen. The clip is placed in the video at `shownAt`, so generating
     * it never delays the picture. Returns how long the voice runs, plus a short pause, or 0 without QA_VOICE.
     */
    const voice = async (text, shownAt) => {
        if (!VOICE) return 0;
        const file = path.join(OUT, 'audio', `${String(cues.length + 1).padStart(2, '0')}.${KOKORO ? 'wav' : 'aiff'}`);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const ms = await speak(text, file);
        cues.push({ file, at: shownAt - startedAt });
        return ms + 300;
    };

    /* Hold the screen until the voice finishes, or for `fallback` ms without a voice, counted from `shownAt`. */
    const hold = (shownAt, spoken, ms, fallback) =>
        sleep(Math.max(0, (spoken ? Math.max(ms || 0, spoken) : ms || fallback) - (Date.now() - shownAt)));

    const snap = (name) =>
        page.screenshot({ path: path.join(OUT, 'shots', `${String(++shot).padStart(2, '0')}${name ? '-' + name : ''}.png`) });

    /* Captions live in the browser top layer, so modal backdrops can't blur or cover them. */
    const caption = async (text, ms) => {
        await page.evaluate((t) => {
            let el = document.getElementById('qa-caption');
            if (!el) {
                el = document.createElement('div');
                el.id = 'qa-caption';
                el.setAttribute('popover', 'manual');
                el.style.cssText =
                    'position:fixed;inset:auto 0 24px 0;margin:0 auto;width:fit-content;max-width:1100px;' +
                    'background:rgba(20,20,20,.92);color:#fff;font:600 20px/1.4 -apple-system,system-ui,sans-serif;' +
                    'padding:14px 22px;border-radius:10px;border:0;box-shadow:0 6px 24px rgba(0,0,0,.35);text-align:center';
                document.body.appendChild(el);
            }
            el.textContent = t;
            try {
                el.hidePopover();
            } catch (e) {}
            el.showPopover();
        }, text);
        const shownAt = Date.now();
        await snap();
        await hold(shownAt, await voice(text, shownAt), ms, readMs(text));
    };

    /* Full-screen title card. Lines may contain simple HTML such as <b> or <code>. */
    const card = async (title, lines, ms) => {
        const plain = (s) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        await page.setContent(`<html><body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#0f2e2a;color:#fff;font-family:-apple-system,system-ui,sans-serif">
            <div style="max-width:1050px;padding:40px"><h1 style="font-size:40px;margin:0 0 24px;color:#69e09c">${title}</h1>
            ${lines.map((l) => `<p style="font-size:24px;line-height:1.5;margin:0 0 14px">${l}</p>`).join('')}</div></body></html>`);
        const shownAt = Date.now();
        await snap();
        const words = lines.join(' ').replace(/<[^>]+>/g, ' ').split(/\s+/).length + title.split(/\s+/).length;
        const spoken = await voice([title, ...lines].map(plain).join('. '), shownAt);
        await hold(shownAt, spoken, ms, Math.max(5000, (words / 3) * 1000));
    };

    const go = async (url) => {
        await page.goto(url.startsWith('http') ? url : BASE + url);
        await page.waitForLoadState('networkidle');
    };

    /*
     * Log in through a request that shares the browser's cookies, so the video never shows the login
     * screen. The page stays where it is; `go()` to where the next step starts.
     */
    const login = async (user = 'admin', pass = 'password') => {
        await context.clearCookies();
        await context.addCookies([{ name: 'wordpress_test_cookie', value: 'WP Cookie check', url: BASE }]);
        await context.request.post(`${BASE}/wp-login.php`, {
            form: { log: user, pwd: pass, testcookie: '1', 'wp-submit': 'Log In', redirect_to: `${BASE}/wp-admin/` },
        });
        const cookies = await context.cookies(BASE);
        if (!cookies.some((c) => c.name.startsWith('wordpress_logged_in_'))) {
            throw new Error(`Login as ${user} failed at ${BASE}/wp-login.php`);
        }
    };

    /* A native <select> can't be captured open. Expand it into an on-page list for a few seconds instead. */
    const showSelect = async (selector, ms = 5000) => {
        await page.locator(selector).evaluate((sel) => {
            sel.size = sel.options.length + sel.querySelectorAll('optgroup').length;
            sel.style.cssText += ';position:relative;z-index:99999;height:auto;';
        });
        await sleep(ms);
        await page.locator(selector).evaluate((sel) => (sel.size = 0));
    };

    /* Close the browser and copy the video to `dest`, with the voice track mixed in when QA_VOICE is set. */
    const finish = async (dest) => {
        await context.close();
        await browser.close();
        if (kokoro) {
            kokoro.proc.stdin.end();
            kokoro = undefined;
        }
        const dir = path.join(OUT, 'video');
        let video = fs.readdirSync(dir).filter((f) => f.endsWith('.webm')).map((f) => path.join(dir, f))[0];
        if (cues.length) {
            const voiced = path.join(OUT, 'voiced.webm');
            const inputs = cues.flatMap((c) => ['-i', c.file]);
            const delays = cues.map((c, i) => `[${i + 1}:a]adelay=${c.at}|${c.at}[a${i}]`).join(';');
            const mix = `${cues.map((c, i) => `[a${i}]`).join('')}amix=inputs=${cues.length}:normalize=0[voice]`;
            execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', video, ...inputs, '-filter_complex', `${delays};${mix}`,
                '-map', '0:v', '-map', '[voice]', '-c:v', 'copy', '-c:a', 'libopus', voiced]);
            video = voiced;
        }
        if (dest) fs.copyFileSync(video, dest);
        return video;
    };

    /*
     * The drawn cursor. Playwright's own clicks jump straight to the target, so `click` and `type` glide
     * the cursor there first, in an eased curve, and pause before pressing. Positions are pushed to the
     * page directly as well as through mouse events, so the cursor keeps moving over iframes (card fields).
     */
    let at = { x: width * 0.55, y: height * 0.45 }; // where the drawn cursor starts on a fresh page
    const target = (t) => (typeof t === 'string' ? page.locator(t).first() : t);
    const moveTo = async (t) => {
        const loc = target(t);
        await loc.scrollIntoViewIfNeeded();
        const box = await loc.boundingBox();
        if (!box) return;
        const to = { x: box.x + box.width * (0.4 + Math.random() * 0.2), y: box.y + box.height * (0.4 + Math.random() * 0.2) };
        const from = at;
        const distance = Math.hypot(to.x - from.x, to.y - from.y);
        const steps = Math.max(8, Math.min(40, Math.round(distance / 18)));
        const bend = { x: (from.y - to.y) * 0.15, y: (to.x - from.x) * 0.15 };
        for (let i = 1; i <= steps; i++) {
            const k = i / steps;
            const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
            const arc = Math.sin(Math.PI * e);
            const x = from.x + (to.x - from.x) * e + bend.x * arc;
            const y = from.y + (to.y - from.y) * e + bend.y * arc;
            await page.mouse.move(x, y);
            await page.evaluate(([px, py]) => window.__qaCursor && window.__qaCursor(px, py), [x, y]).catch(() => {});
            await sleep(12);
        }
        at = to;
        await sleep(120 + Math.random() * 180);
    };
    const click = async (t, options) => {
        await moveTo(t);
        await page.evaluate(() => window.__qaCursorPress && window.__qaCursorPress()).catch(() => {});
        await target(t).click(options);
    };
    /* Click a field, then type at a person's pace. */
    const type = async (t, text) => {
        await click(t);
        await target(t).pressSequentially(text, { delay: 55 + Math.random() * 45 });
    };

    return { browser, context, page, caption, card, go, login, snap, showSelect, finish, click, type, moveTo };
}

module.exports = {
    pronounce, start, checkout, sleep, BASE, OUT };
