"""Local, non-executing extraction of supplier originals. No network/AI calls."""
import argparse
import json
import os
import re
import struct
import subprocess
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path, PurePosixPath
from zipfile import ZipFile


def unit(ordinal, kind, label, text, structured=None):
    return {'ordinal': ordinal, 'kind': kind, 'label': label, 'text': text,
            'status': 'text' if len(text.strip()) >= 12 else 'needs_ocr',
            'structured': structured or {}}


def result(units, notes, metadata=None):
    pending = [u for u in units if u['status'] == 'needs_ocr']
    text_units = [u for u in units if u['status'] == 'text']
    return {'status': 'partial' if pending and text_units else 'needs_ocr' if pending or not units else 'text_ready',
            'units': units, 'notes': notes, 'metadata': metadata or {},
            'issues': [{'ordinal': u['ordinal'], 'code': 'TEXT_LAYER_LOW_OR_ABSENT',
                        'detail': '文字层为空或较少；可能为空白、封面或图像内容，待OCR或人工确认。'} for u in pending]}


def local_name(tag):
    return tag.rsplit('}', 1)[-1]


def safe_xml(z, name):
    i = z.getinfo(name)
    if i.file_size > 32 * 1024 * 1024:
        raise ValueError('OFFICE_XML_TOO_LARGE')
    raw = z.read(name)
    if b'<!DOCTYPE' in raw.upper() or b'<!ENTITY' in raw.upper():
        raise ValueError('OFFICE_EXTERNAL_DEFINITION')
    return ET.fromstring(raw)


def relationships(z, part):
    root = safe_xml(z, part)
    return {n.attrib['Id']: n.attrib.get('Target', '') for n in root
            if n.attrib.get('TargetMode') != 'External'}


def part_target(prefix, target):
    if not target or '\\' in target or '..' in PurePosixPath(target).parts:
        raise ValueError('OFFICE_RESOURCE_PATH')
    target = target.lstrip('/') if target.startswith('/') else prefix + target
    if not target.startswith(prefix):
        raise ValueError('OFFICE_RESOURCE_PATH')
    return target


def paragraph_text(root):
    rows = []
    for paragraph in root.iter():
        if local_name(paragraph.tag) != 'p':
            continue
        pieces = []
        for n in paragraph.iter():
            kind = local_name(n.tag)
            if kind == 't':
                pieces.append(n.text or '')
            elif kind == 'tab':
                pieces.append('\t')
            elif kind in ('br', 'cr'):
                pieces.append('\n')
        text = ''.join(pieces)
        if text.strip():
            rows.append(text)
    return '\n'.join(rows)


def extract_office(file):
    with ZipFile(file) as z:
        infos = z.infolist()
        if len(infos) > 15000 or any('vbaProject.bin' in i.filename or '..' in PurePosixPath(i.filename).parts for i in infos):
            raise ValueError('OFFICE_PACKAGE_UNSUPPORTED')
        names = set(z.namelist())
        units = []
        if file.suffix.lower() == '.docx':
            parts = ['word/document.xml'] + sorted(n for n in names if re.fullmatch(r'word/(?:header\d+|footer\d+|footnotes|endnotes)\.xml', n))
            for part in parts:
                root = safe_xml(z, part)
                text = paragraph_text(root)
                units.append(unit(len(units) + 1, 'document', '正文' if part == 'word/document.xml' else part, text, {'part': part}))
            # Keep screenshots separate from the native paragraphs and their offsets.
            if 'word/_rels/document.xml.rels' in names:
                rels = relationships(z, 'word/_rels/document.xml.rels')
                seen = set()
                for node in safe_xml(z, 'word/document.xml').iter():
                    if local_name(node.tag) != 'blip':
                        continue
                    rid = next((v for k, v in node.attrib.items() if local_name(k) == 'embed'), '')
                    target = rels.get(rid, '')
                    if not target:
                        continue
                    asset = part_target('word/', target)
                    if asset in seen or not asset.startswith('word/media/') or Path(asset).suffix.lower() not in ('.png', '.jpg', '.jpeg', '.tif', '.tiff', '.bmp'):
                        continue
                    seen.add(asset)
                    units.append(unit(len(units)+1, 'image', '正文插图 '+str(len(seen)), '', {'part': asset}))
            return result(units, ['原文和正文插图分别登记；图中文字经识别后单独核对。'])
        if file.suffix.lower() == '.pptx':
            presentation = safe_xml(z, 'ppt/presentation.xml')
            rels = relationships(z, 'ppt/_rels/presentation.xml.rels')
            ids = [n for n in presentation.iter() if local_name(n.tag) == 'sldId']
            for item in ids:
                rid = next((v for k, v in item.attrib.items() if local_name(k) == 'id' and k.startswith('{')), None)
                part = part_target('ppt/', rels.get(rid, ''))
                slide = safe_xml(z, part)
                units.append(unit(len(units) + 1, 'slide', '第' + str(len(units) + 1) + '页', paragraph_text(slide), {'part': part, 'embeddedImagesNotRecognized': True}))
            return result(units, ['按原始页序提取PPT文字及表格文字；不识别背景和嵌入图片中的文字，不生成或修改页面。'])
        if file.suffix.lower() == '.xlsx':
            workbook = safe_xml(z, 'xl/workbook.xml')
            rels = relationships(z, 'xl/_rels/workbook.xml.rels')
            shared = []
            if 'xl/sharedStrings.xml' in names:
                for n in safe_xml(z, 'xl/sharedStrings.xml'):
                    shared.append(''.join(t.text or '' for t in n.iter() if local_name(t.tag) == 't'))
            for sheet in (n for n in workbook.iter() if local_name(n.tag) == 'sheet'):
                rid = next(v for k, v in sheet.attrib.items() if local_name(k) == 'id')
                part = part_target('xl/', rels.get(rid, ''))
                root = safe_xml(z, part)
                cells, lines = [], []
                for row in (n for n in root.iter() if local_name(n.tag) == 'row'):
                    values = []
                    for c in row:
                        if local_name(c.tag) != 'c':
                            continue
                        address, kind = c.attrib.get('r', ''), c.attrib.get('t', 'n')
                        value = next((n.text or '' for n in c if local_name(n.tag) == 'v'), '')
                        formula = next((n.text or '' for n in c if local_name(n.tag) == 'f'), None)
                        if kind == 's':
                            value = shared[int(value)] if value else ''
                        elif kind == 'inlineStr':
                            value = ''.join(n.text or '' for n in c.iter() if local_name(n.tag) == 't')
                        if value or formula:
                            cells.append({'address': address, 'value': value, 'type': kind, 'styleIndex': c.attrib.get('s'), 'formula': formula, 'cachedValueOnly': formula is not None})
                            values.append(address + '=' + (value if value else '[公式缓存缺失]'))
                    if values:
                        lines.append(' | '.join(values))
                units.append(unit(len(units) + 1, 'sheet', sheet.attrib.get('name', ''), '\n'.join(lines), {'part': part, 'cells': cells}))
            return result(units, ['保留原工作表、单元格坐标和公式缓存；不执行公式、不刷新外链，不把数字日期格式推断为已确认日期。'])
    raise ValueError('UNSUPPORTED_OFFICE_FORMAT')


def extract_pdf(file, pdftotext, pdfinfo):
    proc = subprocess.run([pdfinfo, str(file)], capture_output=True, timeout=120)
    if proc.returncode:
        raise ValueError('PDF_METADATA_FAILED')
    match = re.search(r'^Pages:\s+(\d+)', proc.stdout.decode('utf-8', 'replace'), re.M)
    if not match or not 0 < int(match[1]) <= 20000:
        raise ValueError('PDF_PAGE_COUNT_INVALID')
    count = int(match[1])
    with tempfile.TemporaryDirectory(prefix='zhouzhi-knowledge-') as tmp:
        target = Path(tmp) / 'text.txt'
        proc = subprocess.run([pdftotext, '-layout', '-enc', 'UTF-8', str(file), str(target)], capture_output=True, timeout=180)
        if proc.returncode or not target.is_file():
            raise ValueError('PDF_TEXT_EXTRACTION_FAILED')
        if target.stat().st_size > 128 * 1024 * 1024:
            raise ValueError('PDF_TEXT_TOO_LARGE')
        text = target.read_text(encoding='utf-8')
    pages = text.split('\f')
    # pdftotext emits a final page terminator. It is never an extra blank page,
    # including when the text extractor returns fewer pages than pdfinfo reports.
    if len(pages) > 1 and not pages[-1].strip():
        pages.pop()
    if len(pages) != count:
        raise ValueError('PDF_TEXT_PAGE_COUNT_MISMATCH')
    units = [unit(i + 1, 'page', '第' + str(i + 1) + '页', p.rstrip(), {'page': i + 1, 'extraction': 'pdf_text_layer'}) for i, p in enumerate(pages)]
    return result(units, ['按真实PDF页码保存文字层；图像、图表及扫描文字尚未OCR，文字层非空不代表图像内容已覆盖。'], {'pageCount': count})


def extract_dwg(file):
    # Local text inventory only. Block definitions and attributes are NOT counts
    # of installed devices, and text order is NOT flow topology or drawing pages.
    with tempfile.TemporaryDirectory(prefix='zhouzhi-knowledge-dwg-') as tmp:
        output = Path(tmp) / 'drawing.json'
        proc = subprocess.run([os.environ.get('ZHOUZHI_DWGREAD_BIN', 'dwgread'),
                               '-O', 'JSON', '-o', str(output), str(file)],
                              stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=180)
        if proc.returncode or not output.is_file():
            raise ValueError('DWG_TEXT_EXTRACTION_FAILED')
        if output.stat().st_size > 256 * 1024 * 1024:
            raise ValueError('DWG_TEXT_TOO_LARGE')
        objects = json.loads(output.read_text(encoding='utf-8')).get('OBJECTS')
        if not isinstance(objects, list):
            raise ValueError('DWG_OBJECTS_MISSING')
    entries = []
    for obj in objects:
        if obj.get('entity') not in ('TEXT', 'MTEXT', 'ATTRIB', 'ATTDEF'):
            continue
        raw = obj.get('text', obj.get('text_value', ''))
        if not isinstance(raw, str) or not raw.strip():
            continue
        text = raw.replace('\\P', '\n').replace('%%d', '°').replace('%%c', 'Ø')
        text = re.sub(r'\\[A-Za-z][^;]*;', '', text).replace('{', '').replace('}', '')
        handle = obj.get('handle', [])
        handle = str(handle[-1]) if isinstance(handle, list) and handle else 'unknown'
        entries.append({'handle': handle, 'entity': obj['entity'], 'rawText': raw, 'text': text})
    units = []
    for start in range(0, len(entries), 80):
        batch = entries[start:start+80]
        units.append(unit(len(units)+1, 'document', '图纸文字片段 '+str(len(units)+1)+'（非图幅页码）',
                          '\n'.join('['+x['entity']+' #'+x['handle']+'] '+x['text'] for x in batch),
                          {'extraction': 'dwg_text_inventory', 'entities': batch, 'topologyVerified': False}))
    if not units:
        units = [unit(1, 'document', '图纸文字（未提取到）', '')]
    return result(units, ['仅提取图纸文字、属性与块定义，未核验图框、空间位置、连接关系和设备数量；文字顺序不是流程顺序，不能作为施工图或选型定论。'])


def extract(file, pdftotext, pdfinfo):
    ext = file.suffix.lower()
    if ext == '.pdf':
        return extract_pdf(file, pdftotext, pdfinfo)
    if ext in ('.docx', '.pptx', '.xlsx'):
        return extract_office(file)
    if ext == '.dwg':
        return extract_dwg(file)
    if ext == '.png':
        with file.open('rb') as f:
            header = f.read(24)
        if header[:8] != b'\x89PNG\r\n\x1a\n':
            raise ValueError('INVALID_PNG')
        width, height = struct.unpack('>II', header[16:24])
        u = unit(1, 'image', '原图', '', {'width': width, 'height': height})
        return result([u], ['图片原件和尺寸已登记，文字待OCR。'])
    if ext == '.mp4':
        return {'status': 'media_only', 'units': [{'ordinal': 1, 'kind': 'media', 'label': '原始视频', 'text': '', 'status': 'media_only', 'structured': {}}], 'notes': ['仅登记原始视频；尚未转写音频或识别视频画面。'], 'metadata': {}, 'issues': [{'code': 'MEDIA_NOT_TRANSCRIBED', 'detail': '原始视频已保存，尚未提取音视频内容。'}]}
    raise ValueError('UNSUPPORTED_FORMAT')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('file', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--pdftotext', default=os.environ.get('ZHOUZHI_PDFTOTEXT_BIN', 'pdftotext'))
    parser.add_argument('--pdfinfo', default=os.environ.get('ZHOUZHI_PDFINFO_BIN', 'pdfinfo'))
    args = parser.parse_args()
    data = extract(args.file, args.pdftotext, args.pdfinfo)
    args.output.write_text(json.dumps(data, ensure_ascii=False))
    args.output.chmod(0o600)
