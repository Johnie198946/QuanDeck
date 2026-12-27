"""Optional isolated Playwright check. It cannot reach the login server."""

import argparse
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1] / "web"
BASE = "https://portal.invalid"
TERMS = {
    "title": "服务协议",
    "version": "fixture",
    "sections": [{"title": "隐私保护", "clauses": ["仅供界面测试。"]}],
}
DOCUMENT = "独立测试资料 <script>throw Error('forbidden')</script>"


def check(page, width, output):
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    approved = False
    called = []

    def respond(route):
        nonlocal approved
        url = route.request.url
        assert url.startswith(BASE + "/"), "external request"
        endpoint = url.removeprefix(BASE).split("?")[0]
        if endpoint in ("/", "/portal.js", "/portal.css"):
            return route.fulfill(
                path=str(ROOT / (endpoint[1:] or "index.html")),
                headers={
                    "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; form-action 'none'"
                },
            )
        called.append(endpoint)
        if endpoint == "/api/v1/auth/phone/send-code":
            return route.fulfill(json={"success": True})
        if endpoint == "/api/v1/auth/phone/login":
            return route.fulfill(json={"success": True, "token": "sample-portal-token"})
        if endpoint == "/api/v1/legal/agreement":
            return route.fulfill(json=TERMS)
        assert route.request.headers["authorization"] == "Bearer sample-portal-token"
        if endpoint == "/api/v1/me/agreement-acceptance":
            assert route.request.post_data_json["agreement_version"] == TERMS["version"]
            approved = True
            return route.fulfill(json={"acknowledged": True})
        if endpoint == "/api/v1/me/session":
            return route.fulfill(status=200 if approved else 428, json={"ok": approved})
        if endpoint == "/api/knowledge/wiki":
            return route.fulfill(
                json={
                    "entries": [
                        {"slug": "v" + str(i), "title": "测试条目 " + str(i)}
                        for i in range(44)
                    ]
                }
            )
        if endpoint == "/api/knowledge/search":
            return route.fulfill(
                json={
                    "docs": [
                        {
                            "title": "独立测试",
                            "path": "wiki/sample.md",
                            "snippet": DOCUMENT,
                        }
                    ]
                }
            )
        assert endpoint == "/api/knowledge/wiki/sample"
        return route.fulfill(json={"title": "独立测试", "content": DOCUMENT})

    page.route("**/*", respond)
    page.goto(BASE + "/")
    expect(page.locator("h1:visible")).to_have_text("登录知识库")
    assert not called
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    if output:
        page.screenshot(path=str(output / f"login-{width}.png"), full_page=True)
    page.keyboard.press("Tab")
    expect(page.locator("#phone")).to_be_focused()
    page.locator("#phone").fill("13800000000")
    page.locator("#send").click()
    expect(page.locator("#code")).to_be_focused()
    page.locator("#code").fill("000000")
    page.keyboard.press("Enter")
    expect(page.locator("#review")).to_be_focused()
    page.keyboard.press("Enter")
    expect(page.locator("#accept")).to_be_disabled()
    assert not approved
    page.keyboard.press("Escape")
    expect(page.locator("#review")).to_be_focused()
    page.keyboard.press("Enter")
    page.locator("#consent").check()
    page.locator("#accept").click()
    expect(page.locator("#query")).to_be_focused()
    page.locator("#all").click()
    expect(page.locator("#results li")).to_have_count(40)
    page.locator("#more").click()
    expect(page.locator("#results li")).to_have_count(44)
    page.locator("#query").fill("测试")
    page.keyboard.press("Enter")
    page.get_by_role("button", name="独立测试").click()
    expect(page.locator("#body")).to_have_text(DOCUMENT)
    assert page.locator("#body script").count() == 0
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    if output:
        page.screenshot(path=str(output / f"reading-{width}.png"))
    page.keyboard.press("Escape")
    page.locator("#exit").click()
    expect(page.locator("#phone")).to_be_focused()
    assert page.locator("#results li").count() == 0
    assert not page.evaluate("localStorage.length + sessionStorage.length")
    assert all("428" in msg for msg in errors), errors
    assert approved
    print(f"{width}px · login, agreement, paging, search, reading, logout, keyboard OK")


def run():
    args = argparse.ArgumentParser()
    args.add_argument("--output", type=Path)
    options = args.parse_args()
    with sync_playwright() as api:
        browser = api.chromium.launch(
            executable_path=str(Path.home()/".codex/browser-tests/chromium")
            if sys.platform == "darwin" else None
        )
        try:
            for width, height in ((320, 720), (768, 900), (1024, 768), (1440, 900)):
                context = browser.new_context(
                    viewport={"width": width, "height": height}, service_workers="block"
                )
                try:
                    page = context.new_page()
                    page.set_default_timeout(16000)
                    check(page, width, options.output)
                finally:
                    context.close()
        finally:
            browser.close()


if __name__ == "__main__":
    run()
