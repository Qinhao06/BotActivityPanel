"""Build a deterministic plugin ZIP using only reviewed runtime files."""
from hashlib import sha256
import json
from pathlib import Path
import re
from zipfile import ZIP_STORED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parent.parent
MODULES = """
adapter avatar board cli diagnostics digest execution explore history inventory lifecycle lineage local
model navigation panel picker protocol reader stream styles view worker
""".split()
DOCS = "INSTALL.md board.png project.png timeline.png icon.png cover.png preview.png projects.png install.png git.png folder.png access.png".split()
FILES = (["LICENSE", "README.md", "orca-plugin.json"] +
         [f"docs/{name}" for name in DOCS] + [f"src/{m}.ts" for m in MODULES])


def main():
    manifest = json.loads((ROOT / "orca-plugin.json").read_bytes())
    version = manifest["version"]
    if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version):
        raise ValueError("Expected a stable version")
    for name in ["package.json", "package-lock.json"]:
        if json.loads((ROOT / name).read_bytes())["version"] != version:
            raise ValueError(f"Version mismatch in {name}")

    content = {}
    for name in FILES:
        path = ROOT / name
        if not path.is_file() or path.resolve() != path:
            raise ValueError(f"Expected a regular file at {name}")
        content[name] = path.read_bytes()

    output = ROOT / "dist"
    if output.is_symlink():
        raise ValueError("Expected a local output directory")
    output.mkdir(exist_ok=True)
    archive = output / f"bot-activity-{version}.zip"
    checksum = archive.with_suffix(".zip.sha256")
    if archive.is_symlink() or checksum.is_symlink():
        raise ValueError("Refusing symlink output")
    with ZipFile(archive, "w", compression=ZIP_STORED) as z:
        for name, data in sorted(content.items()):
            info = ZipInfo("bot-activity/" + name, (1980, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            z.writestr(info, data)
    digest = sha256(archive.read_bytes()).hexdigest()
    checksum.write_bytes(f"{digest}  {archive.name}\n".encode("ascii"))
    print(digest, archive.name)


if __name__ == "__main__":
    main()
