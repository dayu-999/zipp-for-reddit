#!/usr/bin/env python3
"""Real Chrome MV3 E2E verification for Zipp for Reddit."""

import json
import shutil
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

EXT_DIR = Path(__file__).resolve().parent.parent / "extension"
SHOT_DIR = Path("/tmp/zfr_e2e_shots")
SHOT_DIR.mkdir(parents=True, exist_ok=True)

REDDIT_HTML = """<!doctype html>
<html>
<head><meta charset="utf-8"><title>r/SaaS Test Thread</title></head>
<body>
  <shreddit-app subreddit-name="SaaS">
    <main>
      <shreddit-post author="indie_mike" subreddit-prefixed-name="r/SaaS" post-title="How I hit 2k MRR">
        <h1 slot="title">How I hit 2k MRR without burning ad spend</h1>
        <div slot="text-body">
          <p>Spent months building features nobody wanted. Read my <a href="https://example.com/notes">notes here</a> for details.</p>
        </div>
      </shreddit-post>

      <shreddit-comment author="saas_veteran" thingid="t1_abc">
        <div slot="comment">
          <p>IMO your landing page buries the value proposition, fix the headline first.</p>
        </div>
        <shreddit-comment author="indie_mike" thingid="t1_def">
          <div slot="comment">
            <p>Good catch! Updating the hero copy tonight.</p>
          </div>
        </shreddit-comment>
      </shreddit-comment>

      <shreddit-post author="dev_jp" subreddit-prefixed-name="r/JapanDev" post-title="Japan Dev Thread">
        <a slot="title" href="/r/JapanDev/comments/f1/thread/">Japan Dev Discussion - Nov 27</a>
        <div data-post-click-location="text-body">
          <a href="/r/JapanDev/comments/f1/thread/">
            <div class="feed-card-text-preview">Happy Friday! Have questions about tech careers in Japan? Let's discuss!</div>
          </a>
        </div>
      </shreddit-post>

      <shreddit-composer id="demo-composer">
        <div slot="action-bar" style="display:flex;gap:8px;align-items:center;margin-top:8px;">
          <button type="submit" slot="submit-button">Comment</button>
        </div>
      </shreddit-composer>
    </main>
  </shreddit-app>
  <script>
    window.__submittedPayloads = [];
    class ShredditComposer extends HTMLElement {
      connectedCallback() {
        if (this.shadowRoot) return;
        const root = this.attachShadow({ mode: 'open' });
        root.innerHTML = `
          <style>:host{display:block;border:1px solid #ccc;padding:10px;border-radius:8px;margin:12px 0;}</style>
          <div contenteditable="true" role="textbox" style="min-height:40px;outline:none;"></div>
          <slot name="action-bar"></slot>
        `;
        const btn = this.querySelector('button[type="submit"]');
        const ed = root.querySelector('[contenteditable="true"]');
        btn.addEventListener('click', () => {
          window.__submittedPayloads.push(ed.innerText.trim());
        });
      }
    }
    customElements.define('shreddit-composer', ShredditComposer);
  </script>
</body>
</html>"""


REDDIT_SEARCH_HTML = """<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <title>ai - Reddit Search</title>
  <style>
    .card { position: relative; padding: 12px; }
    .absolute { position: absolute; }
    .inset-0 { top: 0; right: 0; bottom: 0; left: 0; }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0,0,0,0); }
  </style>
</head>
<body>
  <shreddit-app routename="global_serp">
    <main id="main-content">
      <search-telemetry-tracker>
        <div class="card" data-testid="search-post-unit">
          <a data-testid="post-title" id="post-title-t3_s1" class="absolute inset-0" href="/r/artificial/comments/s1/ai_agents/">
            <faceplate-screen-reader-content class="sr-only">Why AI agents are replacing manual scripts in 2026</faceplate-screen-reader-content>
          </a>
          <a href="/r/artificial/">r/artificial</a>
          <h2><span data-testid="post-title-text">Why AI agents are replacing manual scripts in 2026</span></h2>
          <div class="feed-card-text-preview">Sharing practical workflows from our team after three months.</div>
          <div>1.5K votes · 552 comments</div>
        </div>
      </search-telemetry-tracker>
      <search-telemetry-tracker>
        <div data-testid="search-sdui-comment-unit">
          <a href="/r/LocalLLaMA/">r/LocalLLaMA</a>
          <div data-testid="search-comment-content">
            <shreddit-stop-propagation>Local quantization makes this run smoothly on a single laptop.</shreddit-stop-propagation>
          </div>
        </div>
      </search-telemetry-tracker>
    </main>
  </shreddit-app>
</body>
</html>"""


def main() -> None:
    profile = Path(tempfile.mkdtemp(prefix="zfr_chrome_"))
    errors = []
    try:
        with sync_playwright() as p:
            ctx = p.chromium.launch_persistent_context(
                str(profile),
                channel="chromium",
                headless=True,
                args=[
                    f"--disable-extensions-except={EXT_DIR}",
                    f"--load-extension={EXT_DIR}",
                    "--no-sandbox",
                ],
            )
            ctx.on("pageerror", lambda err: errors.append(f"pageerror: {err}"))

            # Mock Reddit page + Google Translate fallback at context level (captures service worker requests too!)
            def handle_route(route):
                u = route.request.url
                if u.startswith("chrome-extension://"):
                    route.continue_()
                    return
                if "reddit.com/search" in u:
                    route.fulfill(status=200, content_type="text/html; charset=utf-8", body=REDDIT_SEARCH_HTML)
                    return
                if "reddit.com" in u:
                    route.fulfill(status=200, content_type="text/html; charset=utf-8", body=REDDIT_HTML)
                    return
                if "translate.googleapis.com" in u:
                    from urllib.parse import parse_qs, urlparse
                    qs = parse_qs(urlparse(u).query)
                    tl = qs.get("tl", ["zh-CN"])[0]
                    q = qs.get("q", [""])[0]
                    if tl == "en":
                        out = "I am building a small tool too, really helpful insight!"
                    elif "Happy Friday" in q:
                        out = "周五快乐！对日本技术岗位有任何问题都欢迎来聊！"
                    elif "Japan Dev Discussion" in q:
                        out = "日本开发讨论 - 11月27日"
                    elif "AI agents" in q:
                        out = "为什么 AI 智能体正在取代手写脚本"
                    elif "practical workflows" in q:
                        out = "分享我们团队三个月来的实战工作流。"
                    elif "quantization" in q:
                        out = "本地量化让它在单台笔记本上也能流畅运行。"
                    elif "buries" in q:
                        out = "个人看法，你落地页把核心卖点藏太深了，先改标题。"
                    elif "hero copy" in q:
                        out = "抓得很准！今晚就改首屏文案。"
                    elif "Read my" in q:
                        out = "花了好几个月做没人要的功能。细节看 __ZFRTOK0__。"
                    else:
                        out = "不烧广告费做到月入 2000 美元"
                    route.fulfill(
                        status=200,
                        content_type="application/json",
                        body=json.dumps([[[out, q]]]),
                    )
                    return
                route.abort()

            ctx.route("**/*", handle_route)

            # Wait for MV3 service worker
            sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker", timeout=10000)
            ext_id = sw.url.split("/")[2]
            print("MV3 Service Worker loaded:", sw.url)

            page = ctx.new_page()
            page.on("pageerror", lambda err: errors.append(f"reddit_pageerror: {err}"))
            page.on("console", lambda msg: print("PAGE CONSOLE:", msg.type, msg.text) if msg.type in ("error", "warning") else None)
            page.goto("https://www.reddit.com/r/SaaS/comments/demo123/test/?tl=zh-hans", wait_until="domcontentloaded")
            page.wait_for_timeout(1500)

            assert "?tl=" not in page.url, f"?tl= was not stripped: {page.url}"
            print("PASS 1: ?tl= stripped ->", page.url)

            # Wait for translations to render
            page.wait_for_selector("shreddit-post [slot='title'] .zfr-chip", timeout=8000)
            title_zh = page.locator("shreddit-post [slot='title']").first.inner_text()
            body_href = page.locator("shreddit-post [slot='text-body'] a").get_attribute("href")
            cmt_zh = page.locator("shreddit-comment[thingid='t1_abc'] > [slot='comment']").inner_text()
            feed_preview_zh = page.locator("shreddit-post[author='dev_jp'] [data-post-click-location='text-body']").inner_text()
            chip_shadow = page.locator("shreddit-post [slot='title'] .zfr-chip").first.evaluate("el => getComputedStyle(el).boxShadow")
            assert "2000" in title_zh and "⇄" in title_zh and "Z" not in title_zh, f"Unexpected quiet chip/title: {title_zh}"
            assert chip_shadow == "none", f"Quiet chip must not have heavy box-shadow, got: {chip_shadow}"
            assert body_href == "https://example.com/notes", f"Link lost: {body_href}"
            assert "卖点藏太深" in cmt_zh, f"Comment not translated: {cmt_zh}"
            assert "周五快乐" in feed_preview_zh, f"Feed text-body preview wrapped in <a> did not translate: {feed_preview_zh}"
            print("PASS 2: In-place Chinese translation + link-wrapped feed preview + whisper ⇄ chip")

            # Test quiet ⇄ toggle back and forth
            page.locator("shreddit-post [slot='title'] .zfr-chip").first.click()
            title_orig = page.locator("shreddit-post [slot='title']").first.inner_text()
            assert "How I hit 2k MRR" in title_orig and "⇄ 译" in title_orig, f"Toggle original failed: {title_orig}"
            page.locator("shreddit-post [slot='title'] .zfr-chip").first.click()
            assert "2000" in page.locator("shreddit-post [slot='title']").first.inner_text()
            print("PASS 3: Quiet ⇄ toggle restores original & switches back")

            # Test reply composer Chinese -> English interception
            editor = page.locator("shreddit-composer [contenteditable='true']")
            editor.click()
            page.keyboard.type("我也在做类似的小工具，很有启发！")
            page.locator("shreddit-composer button[type='submit']").click()
            page.wait_for_timeout(1200)
            submitted = page.evaluate("() => window.__submittedPayloads")
            assert len(submitted) == 1 and "small tool" in submitted[0], f"Reply intercept failed: {submitted}"
            print("PASS 4: Reply CN->EN intercepted and submitted:", submitted[0])

            # Test "文 · 保持中文" toggle keeps Chinese intact
            page.locator(".zfr-wen").click()
            assert page.locator(".zfr-wen").get_attribute("aria-pressed") == "true"
            editor.click()
            page.keyboard.press("Meta+a")
            page.keyboard.press("Backspace")
            page.keyboard.type("这条直接发中文原文")
            page.locator("shreddit-composer button[type='submit']").click()
            page.wait_for_timeout(500)
            submitted = page.evaluate("() => window.__submittedPayloads")
            assert len(submitted) == 2 and submitted[1] == "这条直接发中文原文", f"Keep-CN failed: {submitted}"
            print("PASS 5: [文 · 保持中文] preserved Chinese submission:", submitted[1])

            # Test Alt+R shortcut toggles zfr-off
            page.keyboard.press("Alt+KeyR")
            page.wait_for_timeout(300)
            assert page.evaluate("() => document.documentElement.classList.contains('zfr-off')")
            page.keyboard.press("Alt+KeyR")
            page.wait_for_timeout(300)
            assert not page.evaluate("() => document.documentElement.classList.contains('zfr-off')")
            print("PASS 6: Alt+R toggles translation cleanly")

            # Open real popup.html and capture screenshots of collapsed + expanded drawer
            pop = ctx.new_page()
            pop.set_viewport_size({"width": 410, "height": 680})
            pop.goto(f"chrome-extension://{ext_id}/popup.html", wait_until="domcontentloaded")
            pop.wait_for_timeout(500)
            pop.screenshot(path=str(SHOT_DIR / "live_popup_collapsed.png"), full_page=True)
            pop.locator("#drawer").click()
            pop.wait_for_timeout(200)
            pop.locator("#save").click()
            pop.wait_for_timeout(800)
            ping_txt = pop.locator("#pingStatus").inner_text()
            assert "Google" in ping_txt, f"Unexpected pingStatus: {ping_txt}"
            pop.screenshot(path=str(SHOT_DIR / "live_popup_expanded.png"), full_page=True)
            print("PASS 7: Real extension popup rendered & ping succeeded:", ping_txt)

            # Test Reddit search page (/search/?q=ai&type=all...)
            spage = ctx.new_page()
            spage.on("pageerror", lambda err: errors.append(f"search_pageerror: {err}"))
            spage.goto("https://www.reddit.com/search/?q=ai&type=all", wait_until="domcontentloaded")
            spage.wait_for_selector("[data-testid='search-post-unit'] .zfr-chip", timeout=8000)
            # Ensure stretched absolute overlay <a> was NOT corrupted into visible blue text
            overlay_state = spage.locator("a.absolute.inset-0").get_attribute("data-zfr-state")
            assert overlay_state is None, f"Overlay <a> should not be translated, got state={overlay_state}"
            s_title = spage.locator("[data-testid='post-title-text']").inner_text()
            s_prev = spage.locator(".feed-card-text-preview").inner_text()
            s_cmt = spage.locator("[data-testid='search-comment-content'] shreddit-stop-propagation").inner_text()
            assert "AI 智能体" in s_title and "实战工作流" in s_prev and "本地量化" in s_cmt, f"Search translation mismatch: {s_title} | {s_prev} | {s_cmt}"
            # Clicking chip toggles cleanly without navigating away
            spage.locator("[data-testid='search-post-unit'] .zfr-chip").first.click()
            assert "/search/" in spage.url and "Why AI agents" in spage.locator("[data-testid='post-title-text']").inner_text()
            print("PASS 8: Reddit search results translated cleanly (overlay untouched, zero overlap)!")

            assert not errors, f"Runtime errors observed: {errors}"
            print("ALL 8 CHROME MV3 E2E CHECKS PASSED WITH 0 ERRORS!")
            ctx.close()
    finally:
        shutil.rmtree(profile, ignore_errors=True)


if __name__ == "__main__":
    main()
