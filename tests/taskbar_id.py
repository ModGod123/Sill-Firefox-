"""Windows groups and pins windows by this id. It has to be the installer's, or pinning would pin the bare engine."""
import sys
from drive import Sill
s = Sill(sys.argv[1])
try:
    got = s.js("return Cc['@mozilla.org/windows-taskbar;1'].getService(Ci.nsIWinTaskbar).defaultGroupId")
finally:
    s.quit()
print("taskbar id:", got)
sys.exit(got != "MJAGraphics.SillGecko")
