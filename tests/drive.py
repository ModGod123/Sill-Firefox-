"""Start a built Sill and control it. Used by the tests and for screenshots."""
import os, shutil, subprocess, sys, tempfile, time
from pathlib import Path
from marionette_driver.marionette import Marionette

RESULTS = Path(__file__).parent.parent / "test-results"
RESULTS.mkdir(exist_ok=True)


class Sill:
    def __init__(self, app, profile=None, args=()):
        self.app = Path(app)
        self.profile = profile or tempfile.mkdtemp(prefix="sill-")
        exe = self.app / ("firefox.exe" if os.name == "nt" else "firefox")
        port = 2828
        (Path(self.profile) / "user.js").write_text(f'user_pref("marionette.port", {port});\nuser_pref("sill.testing", true);\n')
        self.log = open(RESULTS / "engine.log", "ab")
        self.proc = subprocess.Popen([str(exe), "-app", str(self.app / "browser/application.ini"), "-profile", str(self.profile), "-no-remote", "--marionette", "--remote-allow-system-access", *args], stdout=self.log, stderr=self.log, env={**os.environ, "MOZ_REMOTE_ALLOW_SYSTEM_ACCESS": "1"})
        self.m = Marionette(host="127.0.0.1", port=port)
        self.m.raise_for_port(timeout=90) if hasattr(self.m, "raise_for_port") else None
        self.m.start_session()
        self.m.set_context("chrome")
        self.m.timeout.script = 30

    def js(self, code, *args):
        """Run code in the browser window. May use await; return a JSON-friendly value."""
        r = self.m.execute_async_script("const [args, done] = [[...arguments].slice(0,-1), arguments[arguments.length-1]]; (async () => {" + code + "})().then(v => done({v}), e => done({e: String(e) + '\\n' + (e.stack || '')}));", script_args=args, new_sandbox=True, sandbox="system")
        if "e" in r:
            raise AssertionError(r["e"])
        return r.get("v")

    def until(self, code, what, *args, timeout=20):
        end = time.time() + timeout
        last = None
        while time.time() < end:
            try:
                last = self.js(code, *args)
                if last:
                    return last
            except AssertionError as e:
                last = e
            time.sleep(0.1)
        raise AssertionError(f"timed out waiting for {what}: {last}")

    def shot(self, name):
        f = RESULTS / f"{name}.png"
        if os.name == "nt":
            from PIL import ImageGrab
            ImageGrab.grab().save(f)
        else:
            subprocess.run(["import", "-window", "root", str(f)], check=True)
        return f

    def quit(self):
        try:
            self.js("setTimeout(() => Services.startup.quit(Services.startup.eForceQuit), 50)")
        except Exception:
            pass
        try:
            self.proc.wait(20)
        except subprocess.TimeoutExpired:
            self.proc.kill()
        self.log.close()
