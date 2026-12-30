"""Bundle the unpacked Windows build as a portable copy: extract and run,
with its data in a folder that travels with the program."""
from pathlib import Path
import json
import tempfile
import zipfile

root = Path(__file__).resolve().parents[1]
version = json.loads((root / "package.json").read_text(encoding="utf-8"))["version"]
src = root / "release" / version / "win-unpacked"
dest = src.parent / f"TypeMD-{version}-win-x64-portable.zip"

# A byte order mark keeps the notes readable in older Notepad versions.
NOTES = """\ufeffTypeMD 便携版（免安装）

使用方法
- 把整个 TypeMD 文件夹解压到可以写入的位置，双击 TypeMD.exe 运行。
  不需要安装，也不需要管理员权限。请不要直接在压缩包里运行。
- 文件夹可以整体移动或复制到其他位置、U 盘或另一台电脑。

数据保存在哪里
- 文件夹里的 data 目录保存设置、草稿、本地版本历史和日志，和程序一起移动。
- 升级时把新版本的文件解压覆盖进来，data 不受影响。删除 data 会丢失其中
  的数据，TypeMD 随即改用系统的用户数据目录。
- 如果程序所在位置无法写入（例如只读的 U 盘），TypeMD 会改用系统的用户
  数据目录。实际位置见「帮助 → 关于 TypeMD」。

便携版不注册文件关联，也不出现在「开始」菜单或“卸载程序”列表里。
需要这些功能时请使用安装版。
"""

# app/portable.cjs turns on portable mode when this empty folder exists
# beside the executable.
with tempfile.TemporaryDirectory() as tmp:
    data = Path(tmp) / "data"
    data.mkdir()
    with zipfile.ZipFile(dest, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
        for item in sorted(src.rglob("*")):
            archive.write(item, Path("TypeMD") / item.relative_to(src))
        archive.write(data, "TypeMD/data")
        archive.writestr("TypeMD/便携版说明.txt", NOTES)
with zipfile.ZipFile(dest) as archive:
    names = archive.namelist()
    assert "TypeMD/TypeMD.exe" in names, "TypeMD.exe missing"
    assert "TypeMD/data/" in names, "data folder missing"
    assert archive.getinfo("TypeMD/resources/app.asar").file_size > 0
print(dest)
