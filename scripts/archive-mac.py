"""Archive Mach-O bundles without losing POSIX permissions or framework links."""
import os
from pathlib import Path
import plistlib
import stat
import struct
import sys
import zipfile

directory, out, arch, version = sys.argv[1:]
app = Path(directory) / 'TypeMD.app'
dest = Path(out) / f'TypeMD-{version}-mac-{arch}-unsigned.zip'
with zipfile.ZipFile(dest, 'w', zipfile.ZIP_DEFLATED, compresslevel=5) as z:
    for f in app.rglob('*'):
        rel = f.relative_to(app.parent).as_posix()
        if f.is_symlink():
            link = zipfile.ZipInfo(rel)
            link.create_system = 3
            link.external_attr = f.lstat().st_mode << 16
            z.writestr(link, os.readlink(f))
        else:
            z.write(f, rel)
with zipfile.ZipFile(dest) as z:
    assert z.testzip() is None
    root = 'TypeMD.app/Contents/'
    plist = plistlib.loads(z.read(root + 'Info.plist'))
    assert plist['CFBundleShortVersionString'] == version
    assert plist['CFBundleIdentifier'] == 'studio.typemd.editor'
    assert plist['CFBundleExecutable'] == 'TypeMD'
    binary = z.getinfo(root + 'MacOS/TypeMD')
    assert (binary.external_attr >> 16) & 0o111
    with z.open(binary) as f:
        magic, cpu = struct.unpack('<II', f.read(8))
    assert magic == 0xfeedfacf and cpu == {'arm64':0x100000c, 'x64':0x1000007}[arch]
    assert z.getinfo(root+'Resources/app.asar').file_size > 1024*1024
    assert root+'Resources/default_app.asar' not in z.namelist()
    assert z.getinfo(root + 'Resources/' + plist['CFBundleIconFile']).file_size > 8192
    links = [e for e in z.infolist() if stat.S_ISLNK(e.external_attr >> 16)]
    assert links
    print(dest, 'verified', len(links), 'symlinks, CPU', hex(cpu))
