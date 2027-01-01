#!/usr/bin/env python3
"""Stamps public/index.html with the versions of the site's own scripts, so a browser that kept an old copy loads the new
one: /vplayer.js?v=…, /storyframe.js?v=…, /table.js?v=…, /i18n-en.js?v=… and PROTOCOL_V and MATCHFILE_V (for /protocol.js and /matchfile.js, loaded when they're needed).
Each version is the first 8 hex digits of the file's SHA-1. Run before committing a change to any of them:
    python3 tools/stamp.py"""
import hashlib, pathlib, re
pub = pathlib.Path(__file__).resolve().parent.parent / 'public'
ver = {f: hashlib.sha1((pub / f).read_bytes()).hexdigest()[:8] for f in ('vplayer.js', 'storyframe.js', 'table.js', 'i18n-en.js', 'protocol.js', 'matchfile.js')}
p = pub / 'index.html'
s = p.read_text(encoding='utf-8')
for f in ('vplayer.js', 'storyframe.js', 'table.js', 'i18n-en.js'):
    s, n = re.subn(r'(src="/' + re.escape(f) + r')(?:\?v=[0-9a-z]+)?(")', r'\g<1>?v=' + ver[f] + r'\2', s)
    assert n == 1, (f, n)
s, n = re.subn(r"(const PROTOCOL_V\s*=\s*')[^']*(')", r'\g<1>' + ver['protocol.js'] + r'\2', s)
assert n == 1, ('PROTOCOL_V', n)
s, n = re.subn(r"(const MATCHFILE_V\s*=\s*')[^']*(')", r'\g<1>' + ver['matchfile.js'] + r'\2', s)
assert n == 1, ('MATCHFILE_V', n)
p.write_text(s, encoding='utf-8')
print(' '.join(f'{f}={v}' for f, v in ver.items()))
