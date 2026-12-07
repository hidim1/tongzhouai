"""Render only the authorized original page/image; recognize locally, never execute document content."""
import argparse
import json
import os
import posixpath
import subprocess
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path
from zipfile import ZipFile


def recognize(binary, image, output):
    subprocess.run([binary, str(image), str(output)], check=True, timeout=150, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return json.loads(output.read_text())


def empty_sheet(z, part):
    """Only a genuinely empty sheet; absent raster images alone are not proof."""
    if not part.startswith('xl/worksheets/') or z.getinfo(part).file_size > 2 * 1024 * 1024:
        return False
    raw = z.read(part)
    if b'<!DOCTYPE' in raw.upper() or b'<!ENTITY' in raw.upper():
        raise ValueError('OCR_EXTERNAL_DEFINITION')
    root = ET.fromstring(raw)
    layout = {'sheetPr', 'dimension', 'sheetViews', 'sheetFormatPr', 'cols', 'sheetData',
              'printOptions', 'pageMargins', 'pageSetup', 'headerFooter'}
    if any(n.tag.rsplit('}', 1)[-1] not in layout for n in root):
        return False
    return not any((n.text or '').strip() or n.tag.rsplit('}', 1)[-1] in ('f', 'v', 'is') for n in root.iter())


def run(file, kind, ordinal, binary, source_part=""):
    results = []
    with tempfile.TemporaryDirectory(prefix='zhouzhi-ocr-page-') as tmp:
        folder = Path(tmp)
        if kind == 'page':
            import pypdfium2 as pdfium
            document = pdfium.PdfDocument(str(file))
            try:
                if not 1 <= ordinal <= len(document):
                    raise ValueError('OCR_PAGE_OUT_OF_RANGE')
                page = document[ordinal - 1]
                try:
                    width, height = page.get_size()
                    bitmap = page.render(scale=3000 / max(width, height))
                    try:
                        image = bitmap.to_pil()
                        try:
                            image.save(folder / 'page.png')
                        finally:
                            image.close()
                    finally:
                        bitmap.close()
                finally:
                    page.close()
            finally:
                document.close()
            results.append(('page:' + str(ordinal), recognize(binary, folder / 'page.png', folder / 'ocr.json')))
        elif kind == 'image' and file.suffix.lower() not in ('.xlsx', '.docx'):
            results.append(('original-image', recognize(binary, file, folder / 'ocr.json')))
        elif kind == 'slide' or (kind == 'image' and file.suffix.lower() in ('.xlsx', '.docx')):
            with ZipFile(file) as z:
                original_part = 'ppt/slides/slide' + str(ordinal) + '.xml' if kind == 'slide' else source_part
                if not original_part.startswith(('ppt/slides/', 'xl/worksheets/', 'word/')) or '..' in original_part.split('/'):
                    raise ValueError('OCR_PART_INVALID')
                direct_image = file.suffix.lower() == '.docx' and original_part.startswith('word/media/')
                parts = [] if direct_image else [original_part]
                assets = [original_part] if direct_image else []
                visited = set()
                while parts:
                    current_part = parts.pop()
                    if current_part in visited:
                        continue
                    visited.add(current_part)
                    part = posixpath.join(posixpath.dirname(current_part), '_rels', posixpath.basename(current_part) + '.rels')
                    if part not in z.namelist():
                        continue
                    if z.getinfo(part).file_size > 2 * 1024 * 1024 or len(visited) > 100:
                        raise ValueError('OCR_RELATIONSHIPS_TOO_LARGE')
                    raw = z.read(part)
                    if b'<!DOCTYPE' in raw.upper() or b'<!ENTITY' in raw.upper():
                        raise ValueError('OCR_EXTERNAL_DEFINITION')
                    for relation in ET.fromstring(raw):
                        if relation.attrib.get('TargetMode') == 'External':
                            continue
                        raw_target = relation.attrib.get('Target', '')
                        target = posixpath.normpath(raw_target.lstrip('/') if raw_target.startswith('/') else posixpath.join(posixpath.dirname(current_part), raw_target))
                        if not target.startswith(('ppt/', 'xl/', 'word/')):
                            raise ValueError('OCR_RESOURCE_OUT_OF_RANGE')
                        typ = relation.attrib.get('Type', '').rsplit('/', 1)[-1]
                        if typ == 'image':
                            assets.append(target)
                        elif typ in ('drawing', 'vmlDrawing'):
                            parts.append(target)
                for target in dict.fromkeys(assets):
                    if not target.startswith(('ppt/media/', 'xl/media/', 'word/media/')) or Path(target).suffix.lower() not in ('.png', '.jpg', '.jpeg', '.tif', '.tiff', '.bmp'):
                        raise ValueError('OCR_IMAGE_RESOURCE_UNSUPPORTED')
                    info = z.getinfo(target)
                    if info.file_size > 100 * 1024 * 1024:
                        raise ValueError('OCR_IMAGE_TOO_LARGE')
                    image = folder / (str(len(results)) + Path(target).suffix)
                    image.write_bytes(z.read(target))
                    results.append((target, recognize(binary, image, folder / 'ocr.json')))
                if not results and file.suffix.lower() == '.xlsx' and empty_sheet(z, original_part):
                    return {'text': '', 'lines': [], 'blankCandidate': True, 'reviewRequired': False,
                            'metadata': {'engineVersion': 'mac-text-v1', 'sourceOrdinal': ordinal,
                                         'sourcePart': source_part, 'emptyWorksheet': True,
                                         'note': '核对原XML为空工作表，无单元格值、公式、文字或图形对象；不是OCR失败，不补造内容。'}}
            if not results:
                raise ValueError('OCR_SLIDE_HAS_NO_RASTER_IMAGE')
        else:
            raise ValueError('OCR_UNIT_UNSUPPORTED')
    lines = []
    for asset, result in results:
        lines.extend([{**line, 'sourceAsset': asset} for line in result['lines']])
    return {'text': '\n'.join(r['text'] for _, r in results if r['text']), 'lines': lines,
            'blankCandidate': all(r['blankCandidate'] for _, r in results),
            'reviewRequired': any(r['reviewRequired'] for _, r in results),
            'metadata': {'engineVersion': 'mac-text-v1', 'renderMaxEdge': 3000, 'sourceOrdinal': ordinal, 'kind': kind, 'sourcePart': source_part, 'coordinateSpace': 'normalized-bottom-left',
                         'assets': [asset for asset, _ in results], 'note': '本机OCR原始结果，文字与坐标供后续复核；识别评分不等于工程事实准确率。未执行宏、公式或嵌入对象。'}}


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('file', type=Path)
    p.add_argument('output', type=Path)
    p.add_argument('--kind', choices=['page', 'image', 'slide'], required=True)
    p.add_argument('--ordinal', type=int, required=True)
    p.add_argument('--binary', required=True)
    p.add_argument('--part', default='')
    args = p.parse_args()
    result = run(args.file, args.kind, args.ordinal, args.binary, args.part)
    args.output.write_text(json.dumps(result, ensure_ascii=False))
    args.output.chmod(0o600)
