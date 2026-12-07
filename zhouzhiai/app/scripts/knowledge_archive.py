"""Create an immutable, verified local snapshot. Archive contents are data only."""
import argparse
import hashlib
import json
import os
import re
import shutil
import stat
import tempfile
import unicodedata
from pathlib import Path, PurePosixPath
from zipfile import ZipFile

MAX_ARCHIVE = 1024 * 1024 * 1024
MAX_FILE = 256 * 1024 * 1024
MAX_TOTAL = 2 * 1024 * 1024 * 1024
EXTENSIONS = {'.pdf', '.xlsx', '.doc', '.docx', '.pptx', '.png', '.dwg'}


def digest(file):
    h = hashlib.sha256()
    with file.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            h.update(block)
    return h.hexdigest()


def decoded_name(info):
    name = info.filename
    if not info.flag_bits & 0x800:
        try:
            raw = name.encode('cp437')
        except UnicodeEncodeError:
            # Newer Python already honors the ZIP Unicode-path extra field.
            raw = None
        if raw is not None:
            for encoding in ('utf-8', 'gb18030'):
                try:
                    name = raw.decode(encoding)
                    break
                except UnicodeDecodeError:
                    continue
    name = unicodedata.normalize('NFC', name)
    if ('\\' in name or any(ord(c) < 32 for c in name) or
            name.startswith('/') or re.match(r'^[A-Za-z]:', name) or
            any(p in ('', '.', '..') for p in name.rstrip('/').split('/'))):
        raise ValueError('ARCHIVE_UNSAFE_PATH')
    mode = info.external_attr >> 16
    if stat.S_IFMT(mode) not in (0, stat.S_IFREG, stat.S_IFDIR):
        raise ValueError('ARCHIVE_LINK_OR_SPECIAL_FILE')
    return name


def snapshot(archive, data):
    if data.is_symlink() or not data.is_dir():
        raise ValueError('DATA_DIRECTORY_NOT_READY')
    if archive.is_symlink() or not archive.is_file() or archive.stat().st_size > MAX_ARCHIVE:
        raise ValueError('ARCHIVE_INVALID_OR_TOO_LARGE')
    sha = digest(archive)
    root = data / 'knowledge' / 'archives'
    for folder in (data / 'knowledge', root):
        if folder.is_symlink():
            raise ValueError('SNAPSHOT_SYMLINK')
        folder.mkdir(mode=0o700, exist_ok=True)
    destination = root / sha
    if destination.is_symlink():
        raise ValueError('SNAPSHOT_SYMLINK')
    if destination.exists():
        # The Node importer verifies every retained original, including on reruns.
        return destination.relative_to(data).as_posix()
    staging = Path(tempfile.mkdtemp(prefix='.import-', dir=root))
    try:
        with ZipFile(archive) as z:
            if len(z.infolist()) > 5000:
                raise ValueError('ARCHIVE_TOO_MANY_ENTRIES')
            files, seen, total = [], set(), 0
            for info in z.infolist():
                name = decoded_name(info)
                if info.is_dir() or name.startswith('__MACOSX/') or PurePosixPath(name).name == '.DS_Store':
                    continue
                key = name.casefold()
                if key in seen:
                    raise ValueError('ARCHIVE_DUPLICATE_PATH')
                seen.add(key)
                total += info.file_size
                if (info.file_size > MAX_FILE or total > MAX_TOTAL or info.flag_bits & 1 or
                        PurePosixPath(name).suffix.lower() not in EXTENSIONS):
                    raise ValueError('ARCHIVE_UNSUPPORTED_OR_TOO_LARGE')
                files.append((info, name))
            if not files:
                raise ValueError('ARCHIVE_EMPTY')
            # Strip only a common wrapper, keeping the case/supplier folders intact.
            first = files[0][1].split('/')[0]
            strip = all('/' in n and n.split('/')[0] == first for _, n in files)
            manifest_files = []
            for info, name in sorted(files, key=lambda row: row[1]):
                relative = name.split('/', 1)[1] if strip else name
                target = staging / '原始资料' / relative
                target.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
                h, copied = hashlib.sha256(), 0
                with z.open(info) as source, target.open('xb') as out:
                    os.chmod(target, 0o600)
                    for block in iter(lambda: source.read(1024 * 1024), b''):
                        copied += len(block)
                        if copied > info.file_size or copied > MAX_FILE:
                            raise ValueError('ARCHIVE_SIZE_MISMATCH')
                        h.update(block)
                        out.write(block)
                if copied != info.file_size:
                    raise ValueError('ARCHIVE_SIZE_MISMATCH')
                manifest_files.append({'relativePath': relative, 'sha256': h.hexdigest(), 'bytes': copied})
        # Detect changes to the archive between hashing and extraction.
        if digest(archive) != sha:
            raise ValueError('ARCHIVE_CHANGED')
        manifest = {'version': 1, 'fileCount': len(manifest_files),
                    'source': {'reportedFileCount': len(manifest_files), 'kind': 'operator-local-archive'},
                    'archive': {'sha256': sha}, 'files': manifest_files}
        file = staging / '资料来源与校验清单.json'
        file.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
        file.chmod(0o600)
        staging.rename(destination)
    finally:
        if staging.exists():
            shutil.rmtree(staging)
    return destination.relative_to(data).as_posix()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--archive', type=Path, required=True)
    parser.add_argument('--data', type=Path, required=True)
    args = parser.parse_args()
    print(json.dumps({'snapshot': snapshot(args.archive.absolute(), args.data.absolute())}))
