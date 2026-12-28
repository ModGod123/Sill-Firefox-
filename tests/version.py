"""Which version of Sill's scripts really runs:  version.py APP_DIR PROFILE [EXPECTED]"""
import os, sys, time
from drive import Sill
os.makedirs(sys.argv[2], exist_ok=True)
s = Sill(sys.argv[1], profile=sys.argv[2])
try:
    time.sleep(8)  # long enough for the engine to write its script cache
    got = s.js("return [ChromeUtils.importESModule('chrome://sill/content/Sill.sys.mjs').Sill.version, !!window.SillWindow]")
finally:
    s.quit()
print("running:", got)
sys.exit(len(sys.argv) > 3 and got != [sys.argv[3], True])
