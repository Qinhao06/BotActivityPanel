"""Release checks run without a write token. No network or host data required."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import unittest
from zipfile import ZipFile

from bundle import FILES, ROOT

REPO = "Qinhao06/BotActivityPanel"
PAGE = "https://orca.dev/plugins/qinhao06/botactivitypanel"
STABLE = re.compile(r"v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)")


def require(ok, message):
    if not ok:
        raise ValueError(message)


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT, text=True).strip()


def check_ref(repo, ref, head, main, versions, tags):
    require(repo == REPO and head == main, "Expected upstream main tip")
    tag = "v" + versions[0]
    require(STABLE.fullmatch(tag) and len(set(versions)) == 1, "Version mismatch")
    if ref != "refs/heads/main":
        require(ref == "refs/tags/" + tag, "Expected matching stable tag")
        current = tuple(map(int, STABLE.fullmatch(tag).groups()))
        for old in tags:
            match = STABLE.fullmatch(old)
            if match and old != tag:
                require(tuple(map(int, match.groups())) < current, "Not the newest tag")
    return tag


def check_source(args):
    manifest, package, lock = [json.loads((ROOT / name).read_bytes()) for name in
                               ("orca-plugin.json", "package.json", "package-lock.json")]
    versions = [manifest["version"], package["version"], lock["version"], lock["packages"][""]["version"]]
    require(manifest["id"] == "bot-activity" and manifest["license"] == "MIT"
            and manifest["repository"] == "https://github.com/" + REPO
            and "publisher" not in manifest, "Unexpected plugin identity")
    require(manifest["execution"] == "trusted-worker" and manifest["capabilities"] == [
        {"kind": "settings:own"}, {"kind": "agent:read"}], "Review changed grants")
    require(git("rev-parse", "HEAD") == args.commit, "Wrong checkout")
    tag = check_ref(args.repo, args.ref, args.commit, git("rev-parse", "origin/main"),
                    versions, git("tag").splitlines())
    if args.ref.startswith("refs/tags/"):
        require(git("rev-parse", args.ref + "^{commit}") == args.commit, "Wrong tag target")
    allowed = {s[2:] for s in (ROOT / ".gitignore").read_text().splitlines()
               if s.startswith("!/") and not s.endswith("/")}
    require(set(git("ls-files").splitlines()) == allowed, "Unexpected tracked paths")
    require(all(s.startswith("100644 ") for s in git("ls-files", "-s").splitlines()), "Unsafe file mode")
    require(not git("status", "--porcelain"), "Dirty tree")
    require((ROOT / "docs/CHANGES.md").read_text().startswith("# " + tag + "\n"), "Wrong release notes")
    print(tag)


def inspect_bundle(tag, folder):
    require(STABLE.fullmatch(tag), "Expected stable tag")
    path = folder / f"bot-activity-{tag[1:]}.zip"
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    require(path.with_suffix(".zip.sha256").read_bytes() ==
            f"{digest}  {path.name}\n".encode("ascii"), "Wrong checksum file")
    with ZipFile(path) as z:
        require(not z.comment and z.namelist() == ["bot-activity/" + n for n in sorted(FILES)],
                "Unexpected ZIP contents")
        for item in z.infolist():
            require(item.external_attr == (0o100644 << 16) and not item.extra and not item.comment
                    and item.date_time == (1980, 1, 1, 0, 0, 0), "Unexpected ZIP metadata")
            require(z.read(item) == (ROOT / item.filename.split("/", 1)[1]).read_bytes(), "Source mismatch")
        manifest = json.loads(z.read("bot-activity/orca-plugin.json"))
        require("v" + manifest["version"] == tag, "Wrong bundled version")
    return digest


def make_notes(tag, folder):
    digest = inspect_bundle(tag, folder)
    intro = (f'<a href="{PAGE}"><img src="https://raw.githubusercontent.com/{REPO}/{tag}/docs/install.png" '
             'alt="在 Orca 中查看并安装 Bot 执行看板" width="268"></a>\n\n'
             f'[免终端图文教程](https://github.com/{REPO}/blob/{tag}/docs/INSTALL.md) · '
             f'[在社区目录打开]({PAGE})，选择 **Open in Orca** 后核对来源和授权。\n\n'
             f'也可复制 Git 地址安装最新正式标签。\n\n```text\nhttps://github.com/{REPO}.git\n```\n\n')
    notes = (ROOT / "docs/CHANGES.md").read_text()
    require(notes.startswith("# " + tag + "\n"), "Mismatched notes")
    (folder / "notes.md").write_text(intro + notes.partition("\n")[2].lstrip()
        + f"\n安装包 `bot-activity-{tag[1:]}.zip` 的 SHA-256 为\n\n```text\n{digest}\n```\n")


class Guards(unittest.TestCase):
    def test_origin_and_tags(self):
        good = dict(repo=REPO, ref="refs/tags/v1.2.0", head="a", main="a", versions=["1.2.0"] * 4,
                    tags=["v1.1.9", "v1.2.0"])
        self.assertEqual(check_ref(**good), "v1.2.0")
        for bad in (dict(repo="other/fork"), dict(main="b"), dict(ref="refs/heads/feature"),
                    dict(ref="refs/tags/v1.2.0-rc1"), dict(ref="refs/tags/v01.2.0"),
                    dict(ref="refs/tags/v1.2.1"), dict(versions=["1.2.0", "1.3.0"]),
                    dict(tags=["v1.10.0"]), dict(versions=["1.2.0+build"])):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                check_ref(**(good | bad))


if __name__ == "__main__":
    if sys.argv[1:] == ["test"]:
        unittest.main(argv=sys.argv[:1])
    parser = argparse.ArgumentParser()
    commands = parser.add_subparsers(dest="cmd", required=True)
    check = commands.add_parser("source")
    for key in ["repo", "ref", "commit"]:
        check.add_argument(key)
    notes = commands.add_parser("notes")
    notes.add_argument("tag")
    notes.add_argument("folder", type=Path)
    options = parser.parse_args()
    if options.cmd == "source":
        check_source(options)
    else:
        make_notes(options.tag, options.folder)
