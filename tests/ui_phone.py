"""Exercise the shipped HTML, CSS, training and storage code with synthetic native adapters."""
import json
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread
import unittest

from playwright.sync_api import expect, sync_playwright


ASSETS = Path(__file__).resolve().parents[1] / "app/src/main/assets"


class AssetHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass

BRIDGES = """
window.calls = [];
const success = data => JSON.stringify({ok:true, ...data});
window.NativeStore = {
  read() { return success({state: sessionStorage.getItem('db'), revision: Number(sessionStorage.getItem('rev'))}); },
  save(text, revision) {
    if (revision !== Number(sessionStorage.getItem('rev'))) return JSON.stringify({ok:false,error:'Revision mismatch'});
    sessionStorage.setItem('db',text); sessionStorage.setItem('rev',revision + 1);
    return success({revision:revision + 1});
  },
  pick(op, text, password, id) {
    calls.push({op, text});
    setTimeout(() => FitnessStore.documentResult(id), 0);
    return success({});
  },
  takeResult() { return success({value: window.documentFixture || ''}); }
};
window.NativeWatch = {
  refresh() { calls.push({op:'watch-refresh'}); },
  ack(id) { calls.push({op:'ack',id}); },
  sendPlan(text) { calls.push({op:'send',text}); }
};
window.NativeHealth = {
  connect() { calls.push({op:'ask'}); }, sync() { calls.push({op:'sync'}); },
  manage() { calls.push({op:'manage'}); },
  writeSession(start,end) { calls.push({op:'health-write',start,end}); }
};
"""


class PhoneUi(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), partial(AssetHandler, directory=str(ASSETS)))
        cls.server_thread = Thread(target=cls.server.serve_forever, daemon=True)
        cls.server_thread.start()
        cls.addClassCleanup(cls.server.server_close)
        cls.addClassCleanup(cls.server_thread.join)
        cls.addClassCleanup(cls.server.shutdown)
        cls.index = f"http://127.0.0.1:{cls.server.server_port}/index.html"
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH") or None)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()

    def setUp(self):
        self.context = self.browser.new_context(viewport={"width": 360, "height": 800},
                                                locale="en-US", timezone_id="UTC")
        self.context.add_init_script(BRIDGES)
        self.page = self.context.new_page()
        self.errors = []
        self.page.on("pageerror", lambda error: self.errors.append(str(error)))
        self.page.set_default_timeout(4000)
        self.page.goto(self.index)
        expect(self.button("Start workout A")).to_be_visible()

    def tearDown(self):
        self.context.close()
        self.assertEqual(self.errors, [])

    def button(self, name):
        return self.page.get_by_role("button", name=name, exact=True)

    def open_page(self, name):
        self.page.get_by_role("navigation").get_by_role("button", name=name, exact=True).click()

    def snapshot(self):
        return self.page.evaluate("JSON.parse(sessionStorage.getItem('db'))")

    def save_set(self):
        self.button("Start workout A").click()
        first = self.page.locator("details.exercise").first.locator("fieldset").first
        first.get_by_label("Equipment / exercise").select_option("Hack squat")
        first.get_by_label("Load (lb)").fill("110")
        first.get_by_label("Reps", exact=True).fill("8")
        first.get_by_role("button", name="Save set").click()
        expect(first.locator("legend")).to_have_text("Set 1 · Saved")

    def finish(self):
        self.button("Finish workout").click()
        self.page.get_by_role("dialog").get_by_role("button", name="Finish workout").click()
        expect(self.page.locator("#notice")).to_have_text("Workout saved.")

    def test_log_reopen_rest_complete_and_analyze(self):
        self.page.get_by_label("Training days per week").select_option("2")
        self.save_set()
        self.button("Rest 90 seconds").click()
        self.page.reload()
        expect(self.page.locator("#rest-count")).to_contain_text("Rest remaining")
        expect(self.page.locator("#set-count")).to_contain_text("1 of")
        self.finish()
        self.assertIsNone(self.snapshot()["active"])
        self.assertEqual(self.snapshot()["days"], 2)
        self.open_page("Insights")
        expect(self.page.get_by_role("heading", name="Strength records")).to_be_visible()
        expect(self.page.get_by_text("110 lb × 8 reps", exact=True)).to_be_visible()
        expect(self.page.get_by_role("progressbar", name="Quadriceps · 1 sets this week")).to_be_visible()
        self.assertTrue(self.page.evaluate("handleSystemBack()"))
        expect(self.page.get_by_role("heading", name="Training", exact=True)).to_be_visible()

    def test_deadline_closes_resumed_workout(self):
        self.save_set()
        self.page.evaluate("""() => {
          const data = JSON.parse(sessionStorage.db);
          data.active.start = Date.now() - 3700000;
          delete data.active.lastElapsedMs; delete data.active.lastWallMs;
          sessionStorage.db = JSON.stringify(data);
        }""")
        self.page.reload()
        self.page.wait_for_function("JSON.parse(sessionStorage.db).active === null")
        item = self.snapshot()["history"][0]
        self.assertEqual(item["end"] - item["start"], 3600000)
        self.assertEqual(item["sets"]["0-0"]["w"], 110)

    def test_check_in_optional_metrics_health_and_consent(self):
        self.open_page("Recovery")
        self.button("Review permissions").click()
        self.assertTrue(self.page.evaluate("calls.some(x => x.op === 'ask')"))
        self.page.evaluate("""() => healthResult(JSON.stringify({
          message:'Read sample',weightKg:80,weightTime:new Date().toISOString(),
          bodyFatPercent:20,bodyFatTime:new Date().toISOString()
        }))""")
        self.button("Use readings in check-in").click()
        self.page.get_by_label("Protein (g)").fill("95")
        self.button("Save check-in").click()
        row = self.snapshot()["wellness"][0]
        self.assertEqual(row["weight"], 176.4)
        self.assertEqual(row["bodyFat"], 20)
        self.assertNotIn("sleep", row)
        self.page.reload()
        self.open_page("Recovery")
        expect(self.page.get_by_label("Protein (g)")).to_have_value("95")
        expect(self.button("Share latest workout")).to_be_disabled()
        self.open_page("Training")
        self.save_set()
        self.finish()
        self.open_page("Recovery")
        self.button("Share latest workout").click()
        self.button("Cancel").click()
        self.assertFalse(self.page.evaluate("calls.some(x => x.op === 'health-write')"))
        self.button("Share latest workout").click()
        self.button("Share session").click()
        self.page.wait_for_function("calls.some(x => x.op === 'health-write')")

    def test_plan_and_history_exchange_as_text(self):
        self.open_page("Data")
        self.button("Export workout history").click()
        self.button("Choose file location").click()
        self.page.wait_for_function("calls.some(x => x.op === 'history')")
        exported = self.page.evaluate("JSON.parse(calls.find(x => x.op === 'history').text)")
        self.assertNotIn("wellness", exported)
        update = exported["planUpdateTemplate"]
        update["plans"]["A"][0]["name"] = "<b>Custom press</b>"
        self.page.get_by_text("Paste a plan update", exact=True).click()
        self.page.get_by_label("Plan JSON").fill(json.dumps(update))
        self.button("Preview plan update").click()
        expect(self.page.get_by_role("dialog")).to_contain_text("<b>Custom press</b>")
        self.button("Apply all four plans").click()
        self.open_page("Training")
        expect(self.page.locator("details.exercise").first).to_contain_text("<b>Custom press</b>")
        self.assertEqual(self.page.locator("details.exercise b").count(), 0)
        self.open_page("Data")
        self.page.get_by_label("Plan JSON").fill('{"format":"strategic-fitness-plan","version":2}')
        self.button("Preview plan update").click()
        expect(self.page.locator("#notice")).to_contain_text("version 1")
        self.assertEqual(self.snapshot()["plans"]["A"][0]["name"], "<b>Custom press</b>")

    def test_watch_deduplicates_and_updates_existing_history(self):
        self.open_page("Data")
        self.page.get_by_label("Routine to send").select_option("B2")
        self.button("Send plan to watch").click()
        self.assertEqual(self.page.evaluate("JSON.parse(calls.find(x => x.op === 'send').text).plan"), "B2")
        self.page.evaluate("""() => {
          const start = Date.now()-60000;
          const session = {start,end:start+59000,plan:'A',
            sets:{'0-0':{exercise:'Single-leg leg press',w:40,r:8}}};
          const id = 'ae4d22cf-53c5-4476-acc7-431ffc1d8b31';
          watchWorkout(id,session); watchWorkout(id,session);
        }""")
        self.assertEqual(len(self.snapshot()["history"]), 1)
        self.assertEqual(self.page.evaluate("calls.filter(x => x.op === 'ack').length"), 2)

    def test_backup_merge_cancel_and_accept(self):
        self.open_page("Data")
        self.page.get_by_label("Backup passphrase").fill("synthetic passphrase")
        self.button("Save backup file").click()
        self.page.wait_for_function("calls.some(x => x.op === 'backup')")
        self.page.evaluate("""() => {
          const copy = JSON.parse(calls.find(x=>x.op === 'backup').text);
          copy.wellness = [{date:'2024-01-02',protein:7}];
          window.documentFixture = JSON.stringify(copy);
        }""")
        for accept in (False, True):
            self.page.get_by_label("Backup passphrase").fill("synthetic passphrase")
            self.button("Merge backup file").click()
            self.page.get_by_role("dialog").get_by_role("button", name="Merge records" if accept else "Cancel").click()
            if not accept:
                self.assertIsNone(self.snapshot())
        expect(self.page.locator("#notice")).to_have_text("Backup merged.")
        self.assertEqual(self.snapshot()["wellness"], [{"date":"2024-01-02","protein":7}])

    def test_legacy_recovery_requires_export_before_cleanup(self):
        self.page.evaluate("localStorage.setItem('history','synthetic invalid legacy JSON')")
        self.page.reload()
        expect(self.page.locator("#boot-error")).to_be_visible()
        expect(self.button("Continue after saving original")).to_be_disabled()
        self.button("Save original records").click()
        self.button("Choose private location").click()
        expect(self.button("Continue after saving original")).to_be_enabled()
        self.assertTrue(self.page.evaluate("localStorage.getItem('history') !== null"))
        self.button("Continue after saving original").click()
        self.button("Continue").click()
        expect(self.button("Start workout A")).to_be_visible()
        self.assertIsNone(self.page.evaluate("localStorage.getItem('history')"))

    def test_layout_navigation_and_durable_save_failure(self):
        self.page.evaluate("document.documentElement.style.fontSize = '24px'")
        for name in ("Training", "Insights", "Recovery", "Data"):
            self.open_page(name)
            self.assertTrue(self.page.evaluate("document.documentElement.scrollWidth <= innerWidth"), name)
        self.open_page("Training")
        self.page.evaluate("""NativeStore.save = () => JSON.stringify({ok:false,error:'Synthetic disk failure'})""")
        self.button("Start workout A").click()
        expect(self.page.locator("#notice")).to_have_text("Synthetic disk failure")
        expect(self.button("Start workout A")).to_be_visible()
        self.assertIsNone(self.snapshot())


if __name__ == "__main__":
    unittest.main()
