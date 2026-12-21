from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import json, os, shutil, tempfile, threading
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]
class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
def main():
    screenshots=ROOT/"browser-checks";screenshots.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory() as temporary:
        shutil.copytree(ROOT/"dist",Path(temporary)/"example-tool")
        server=ThreadingHTTPServer(("127.0.0.1",0),partial(QuietHandler,directory=temporary))
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            with sync_playwright() as p:
                browser=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_EXECUTABLE"))
                page=browser.new_page(viewport={"width":1280,"height":1000})
                errors=[];requests=[]
                page.on("pageerror",lambda e:errors.append(str(e)))
                page.on("request",lambda r:requests.append(r.url))
                page.goto(f"http://127.0.0.1:{server.server_port}/example-tool/")
                assert int(page.locator("#count").inner_text())>=30
                assert not any("workers.dev" in u or "probe.example" in u for u in requests)
                page.locator("#field-search").fill("zone Time")
                expect(page.locator("#receipt dt:visible")).to_have_text("Time zone")
                page.locator("#field-category").select_option("Browser")
                expect(page.locator("#none")).to_be_visible()
                page.locator("#reset-fields").click()
                expect(page.locator("#field-search")).to_be_focused()
                assert not any("workers.dev" in u or "probe.example" in u for u in requests)
                page.locator("#save").click()
                assert "0 changed fields" in page.locator("#baseline").inner_text()
                page.set_viewport_size({"width":1100,"height":900})
                page.locator("#capture").click()
                assert "Viewport" in page.locator("#changes").inner_text()
                page.reload()
                assert "Saved" in page.locator("#baseline").inner_text()
                page.route("**/api/browserreceipt/connection",lambda r:r.fulfill(json={"data":{"ip":"192.0.2.17","asn":64501,"organization":"Test network","country":"CA","colo":"YVR","http":"HTTP/2","tls":"TLSv1.3"}}))
                page.locator("#connection").click()
                page.locator("#view-updated").click()
                expect(page.locator("#field-category")).to_have_value("Connection")
                page.get_by_text("192.0.2.17",exact=True).wait_for()
                assert sum("workers.dev" in u for u in requests)==1
                with page.expect_download() as event:page.locator("#export").click()
                data=json.loads(Path(event.value.path()).read_text())
                assert "Locale · Time zone" in data["values"]
                assert not any(k.startswith("Connection ·") for k in data["values"])
                page.locator("#include-network").check()
                with page.expect_download() as event:page.locator("#export").click()
                assert "192.0.2.17" in Path(event.value.path()).read_text()
                page.locator("#forget").click()
                assert "No baseline saved" in page.locator("#baseline").inner_text()
                page.locator("#permissions").click()
                page.get_by_text("Read this site’s permission states. No permission was requested and no device was opened.").wait_for()

                page.screenshot(path=str(screenshots/"desktop.png"),full_page=True)
                page.set_viewport_size({"width":390,"height":844})
                assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
                page.screenshot(path=str(screenshots/"mobile.png"),full_page=True)
                start = len(requests)
                page.goto(f"http://127.0.0.1:{server.server_port}/example-tool/what-is-my-ip/")
                assert not any("workers.dev" in url for url in requests[start:])
                page.locator("#check").click()
                page.get_by_text("192.0.2.17",exact=True).wait_for()
                assert "64501" in page.locator("#result").inner_text()
                comparison = browser.new_context(viewport={"width": 320, "height": 740})
                pair = comparison.new_page()
                pair.on("pageerror", lambda e: errors.append(str(e)))
                traffic = []
                pair.on("request", lambda req: traffic.append(req.url))
                base = f"http://127.0.0.1:{server.server_port}/example-tool/"
                pair.goto(base + "compare-receipts/")
                assert set(traffic) == {base + suffix for suffix in ("compare-receipts/", "compare-receipts/compare.mjs", "style.css", "model.mjs")}
                loaded = len(traffic)
                pair.get_by_role("button", name="Try the worked example").focus()
                pair.keyboard.press("Enter")
                expect(pair.locator("#pair-status")).to_contain_text("Changed: 2. Only before: 1. Only after: 1. Same: 1.")
                assert pair.locator("#field-list li").count() == 0
                pair.locator("#values summary").click()
                pair.locator("#view").select_option("onlyBefore")
                expect(pair.locator("#field-list")).to_contain_text("Not exposed")
                expect(pair.locator("#field-list")).to_contain_text("Absent from export")
                assert pair.evaluate("document.documentElement.scrollWidth <= innerWidth"), pair.evaluate(
                    "Array.from(document.querySelectorAll('body *')).filter(el => el.getBoundingClientRect().right > innerWidth).map(el => [el.tagName,el.id,el.className,el.getBoundingClientRect().right])")
                pair.locator("#clear").click()
                expect(pair.locator("#result")).to_be_hidden()
                def upload(side, body):
                    item = {"name": "private-filename.json", "mimeType": "application/json",
                            "buffer": body if isinstance(body, bytes) else json.dumps(body).encode()}
                    pair.locator(f"#{side}-file").set_input_files(item)
                def receipt(values):
                    return {"schema": "coolcode.browserreceipt.v1", "capturedAt": "2026-01-02T03:04:05Z", "values": values}
                upload("before", receipt({"Connection · Public IP": "192.0.2.19", "<img src=x>": "private-value"}))
                upload("after", receipt({"Connection · Public IP": "192.0.2.20", "<img src=x>": None}))
                expect(pair.locator("#pair-status")).to_contain_text("Changed: 2")
                with pair.expect_download() as exported:
                    pair.locator("#download-summary").click()
                content = Path(exported.value.path()).read_text()
                assert all(value not in content for value in ["192.0.2", "private", "2026-01", "Public IP", "<img"])
                assert json.loads(content)["counts"]["changed"] == 2
                pair.locator("#values summary").click()
                expect(pair.locator("#field-list")).to_contain_text("<img src=x>")
                assert pair.locator("#field-list img").count() == 0
                upload("after", b"not json [private]")
                expect(pair.locator("#result")).to_be_hidden()
                expect(pair.locator("#pair-status")).to_contain_text("could not be read as JSON")
                upload("after", b"x" * 100001)
                expect(pair.locator("#pair-status")).to_contain_text("100,000 bytes")
                upload("after", receipt({}))
                expect(pair.locator("#pair-status")).to_contain_text("Only before: 2")
                assert len(traffic) == loaded, traffic[loaded:]
                assert pair.evaluate("localStorage.length === 0 && sessionStorage.length === 0")
                pair.reload()
                expect(pair.locator("#result")).to_be_hidden()
                expect(pair.locator("#clear")).to_be_disabled()
                comparison.close()
                assert not errors,errors
                browser.close()
            print("Browser checks passed: task flow, privacy, safe rendering and mobile layout")
        finally:server.shutdown()
if __name__=="__main__":main()
