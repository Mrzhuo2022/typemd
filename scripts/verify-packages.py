"""Check packaged application code against the files used for this build."""
import json
from pathlib import Path
import struct
import tarfile
import zipfile

root = Path(__file__).resolve().parents[1]
pkg = json.loads((root / 'package.json').read_text(encoding='utf8'))
version = pkg['version']
out = root / 'release' / version
expected = {p.relative_to(root).as_posix(): p.read_bytes()
            for directory in ('app', 'dist')
            for p in (root / directory).rglob('*') if p.is_file()}


def verify(label, archive):
    # ASAR stores a serialized directory followed by the member data.
    _, size, _, json_length = struct.unpack_from('<IIII', archive)
    header = json.loads(archive[16:16 + json_length])
    offset = 8 + size

    def read(name):
        entry = header
        for part in name.split('/'):
            entry = entry['files'][part]
        start = offset + int(entry['offset'])
        return archive[start:start + entry['size']]

    manifest = json.loads(read('package.json'))
    assert manifest['version'] == version and manifest['main'] == pkg['main']
    for name, data in expected.items():
        assert read(name) == data, f'{label} mismatch in {name}'
    print(label, version, len(expected), 'files match build')


verify('win-x64', (out / 'win-unpacked/resources/app.asar').read_bytes())
portable = out / f'TypeMD-{version}-win-x64-portable.zip'
if portable.exists():
    with zipfile.ZipFile(portable) as z:
        names = z.namelist()
        assert 'TypeMD/TypeMD.exe' in names and 'TypeMD/data/' in names
        verify('win-x64-portable', z.read('TypeMD/resources/app.asar'))
with tarfile.open(out / f'TypeMD-{version}-linux-x64.tar.gz') as tar:
    verify('linux-x64', tar.extractfile('TypeMD/resources/app.asar').read())
for arch in ('arm64', 'x64'):
    with zipfile.ZipFile(out / f'TypeMD-{version}-mac-{arch}-unsigned.zip') as z:
        verify('mac-' + arch, z.read('TypeMD.app/Contents/Resources/app.asar'))
