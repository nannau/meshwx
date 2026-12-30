"""Builds the web app in ../docs from the files here. Run it after any change: python3 build.py"""
import base64
import hashlib
import json
import os
import re

os.chdir(os.path.dirname(os.path.abspath(__file__)))


def read(name):
    with open(name, encoding="utf-8") as f:
        return f.read()


with open("silkscreen.woff2", "rb") as f:
    font = base64.b64encode(f.read()).decode()
parts = {"CODEC": read("codec.js"), "MAP": read("map.js"), "COAST": read("coast.txt"), "SNAP": read("snap.txt"),
         "VARS": json.dumps(json.loads(read("../bot/variables.json")), ensure_ascii=False, separators=(",", ":")),
         "FONT": font, "LAND": read("land.txt")}
page = read("head.html") + "<script>\n" + read("app.js") + "</script></body></html>\n"
for _ in range(2):                                          # some parts hold other parts
    page = re.sub(r"@@(\w+)@@", lambda m: parts[m[1]], page)
page = page.replace("<title>", '<link rel="manifest" href="manifest.webmanifest"><link rel="apple-touch-icon" href="icon.png"><title>', 1)
with open("../docs/index.html", "w", encoding="utf-8") as f:
    f.write(page)
version = hashlib.sha256()
for name in ("index.html", "manifest.webmanifest", "icon.png"):
    with open("../docs/" + name, "rb") as f:
        version.update(f.read())
with open("../docs/sw.js", "w", encoding="utf-8") as f:
    f.write(read("sw.js").replace("@@VERSION@@", version.hexdigest()[:10]))
print("built version", version.hexdigest()[:10])
