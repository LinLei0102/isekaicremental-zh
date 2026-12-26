#!/usr/bin/env python3
"""Mirror every asset of an itch.io HTML game recursively, preserving paths."""
import hashlib
import json
import os
import re
import sys
import urllib.parse
import urllib.request
from collections import deque

BASE = "https://html-classic.itch.zone/html/21705617/"
OUT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else "orig")
os.makedirs(OUT, exist_ok=True)

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36"

REF_PATTERNS = [
    re.compile(r'''(?:src|href)\s*=\s*["']([^"']+)["']''', re.I),
    re.compile(r'''url\(\s*["']?([^"')\s]+)["']?\s*\)''', re.I),
    re.compile(r'''@import\s+["']([^"']+)["']''', re.I),
    # JS string literals that look like local asset paths
    re.compile(r'''["']((?:js|lang|data|content|img|images|assets|css|fonts|sound|audio|sfx|sprites|icons)/[A-Za-z0-9_./-]+\.(?:js|css|png|jpg|jpeg|gif|svg|webp|woff2?|ttf|json|txt|mp3|ogg|wav|html))["']'''),
]

TEXT_EXT = {".html", ".htm", ".js", ".css", ".json", ".txt", ".svg", ".xml", ".bat", ".md"}
SKIP_EXT = {".exe", ".zip"}


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read(), r.headers.get("Content-Type", "")


def candidates(body, text):
    if not text:
        return []
    try:
        s = body.decode("utf-8")
    except UnicodeDecodeError:
        return []
    out = []
    for pat in REF_PATTERNS:
        out.extend(pat.findall(s))
    return out


def main():
    q = deque(["index.html"])
    seen = set()
    manifest = {}
    errors = []
    while q:
        rel = urllib.parse.unquote(q.popleft()).lstrip("/")
        if rel in seen:
            continue
        seen.add(rel)
        if rel.startswith("http") or "//" in rel or ".." in rel:
            continue
        url = urllib.parse.urljoin(BASE, urllib.parse.quote(rel, safe="/"))
        try:
            body, ctype = fetch(url)
        except Exception as e:
            errors.append((rel, str(e)))
            continue
        dest = os.path.join(OUT, *rel.split("/"))
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        with open(dest, "wb") as f:
            f.write(body)
        manifest[rel] = {
            "bytes": len(body),
            "md5": hashlib.md5(body).hexdigest(),
            "content_type": ctype,
        }
        ext = os.path.splitext(rel)[1].lower()
        if ext in TEXT_EXT or ext == "":
            for ref in candidates(body, True):
                if ref.startswith(("http://", "https://", "//", "data:", "mailto:", "#", "javascript:")):
                    continue
                r = urllib.parse.unquote(ref.split("#")[0].split("?")[0]).lstrip("/")
                if r and r not in seen and not r.startswith(".."):
                    q.append(r)
    with open(os.path.join(OUT, "_manifest.json"), "w", encoding="utf-8") as f:
        json.dump({"base": BASE, "files": manifest, "errors": errors}, f, ensure_ascii=False, indent=2)
    print(f"Downloaded {len(manifest)} files, {sum(v['bytes'] for v in manifest.values())} bytes")
    print("Errors:", errors)
    for k in sorted(manifest):
        print(f"  {k}  {manifest[k]['bytes']}")


if __name__ == "__main__":
    main()
