"""Offline font subset for new assistant documents; no global font install."""
import io, json, sys
from pathlib import Path
assets = Path(__file__).parent / 'assistant-assets'
sys.path.insert(0, str(assets / 'fonttools-4.60.1-py3-none-any.whl'))
from fontTools.ttLib import TTFont
from fontTools import subset

payload = json.load(sys.stdin)
text = payload['text']
if not isinstance(text, str) or len(text) > 2_000_000:
    raise ValueError('Invalid font text')
font = TTFont(assets / 'NotoSansCJKsc-Regular.otf')
if font['OS/2'].fsType != 0:
    raise ValueError('Font does not allow embedding')
options = subset.Options()
options.name_IDs = ['*']  # retain copyright and OFL license in the embedded font
subsetter = subset.Subsetter(options=options)
subsetter.populate(text=text + ''.join(chr(c) for c in range(32, 127)) + '\u00a0\u2022\u25e6')
subsetter.subset(font)
# A distinct family per glyph set prevents another open document's smaller
# subset from satisfying this document's font request with missing glyphs.
family = payload['family']
for record in font['name'].names:
    if record.nameID in (1, 4, 6, 16):
        name = family.replace(' ', '') if record.nameID == 6 else family
        record.string = name.encode(record.getEncoding(), errors='strict')
font['CFF '].cff.fontNames = [family.replace(' ', '')]
font['CFF '].cff.topDictIndex[0].FamilyName = family
font['CFF '].cff.topDictIndex[0].FullName = family
out = io.BytesIO()
font.save(out)
sys.stdout.buffer.write(out.getvalue())
