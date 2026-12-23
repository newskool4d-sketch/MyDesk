"""Build Mac ZIPs and check the exact staged files before publishing."""

import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import stat
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[2]
MAC_EXECUTABLES = {"MyDesk Wireless.command", "wireless/runtime/node"}
MAC_HOME = {"wireless/mac-apps.cjs", "wireless/public/mac.html",
            "wireless/public/mac.css", "wireless/public/mac.js"}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def version():
    package = json.loads((ROOT / "wireless/package.json").read_text(encoding="utf-8"))
    lock = json.loads((ROOT / "wireless/package-lock.json").read_text(encoding="utf-8"))
    value = package["version"]
    require(re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", value), "Expected a numeric release version")
    require(lock["version"] == lock["packages"][""]["version"] == value,
            "package.json and package-lock.json versions differ")
    return value


def staged_files(stage):
    files = {}
    for item in stage.rglob("*"):
        require(not item.is_symlink(), f"Unexpected symbolic link: {item}")
        if item.is_file():
            files[item.relative_to(stage).as_posix()] = item
    require(files, "Release stage is empty")
    return files


def pack_mac(stage, manifest, archive):
    files = staged_files(stage)
    names = manifest.read_text(encoding="utf-8").splitlines()
    require(len(names) == len(set(names)) and set(names) == set(files), "Mac package manifest differs from stage")
    require(MAC_EXECUTABLES <= set(files), "Missing Mac executable")
    for name in MAC_EXECUTABLES:
        files[name].chmod(0o755)
    archive.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(archive, "x", compression=ZIP_DEFLATED) as bundle:
        for name in names:
            bundle.write(files[name], "MyDesk/" + name)


def digest(stream):
    result = hashlib.sha256()
    for chunk in iter(lambda: stream.read(1024 * 1024), b""):
        result.update(chunk)
    return result.hexdigest()


def verify(stage, archive, platform):
    files = staged_files(stage)
    required = {"README.md", "WIRELESS.md", "wireless/package.json", "wireless/main.cjs",
                "wireless/server.cjs", "wireless/quota.cjs", "wireless/runtime/LICENSE"}
    required |= ({"MyDesk.exe", "MyDesk Wireless.cmd", "wireless/runtime/node.exe",
                  "Microsoft.Web.WebView2.Core.dll", "Microsoft.Web.WebView2.WinForms.dll",
                  "WebView2Loader.dll"} if platform == "win-x64" else MAC_EXECUTABLES | MAC_HOME)
    if platform == "win-x64":
        require(not MAC_HOME.intersection(files), "Mac home files found in the Windows package")
    require(required <= set(files), "Missing required release files")
    with ZipFile(archive) as bundle:
        items = bundle.infolist()
        names = [item.filename for item in items]
        require(len(names) == len(set(names)), "Duplicate archive paths")
        require(set(names) == {"MyDesk/" + name for name in files}, "ZIP contents differ from stage")
        for item in items:
            name = item.filename.removeprefix("MyDesk/")
            require(not PurePosixPath(name).is_absolute() and ".." not in PurePosixPath(name).parts
                    and "\\" not in name and not item.is_dir(), f"Invalid archive path: {item.filename}")
            if platform != "win-x64":
                mode = item.external_attr >> 16
                require(item.create_system == 3 and stat.S_ISREG(mode), f"Invalid Mac entry mode: {name}")
                require(bool(mode & stat.S_IXUSR) == (name in MAC_EXECUTABLES),
                        f"Unexpected Mac execution permission: {name}")
            with bundle.open(item) as packed, files[name].open("rb") as source:
                require(digest(packed) == digest(source), f"Archive file differs from stage: {name}")
    with archive.open("rb") as payload:
        checksum = digest(payload)
    checksum_path = archive.with_suffix(".sha256")
    checksum_path.write_text(f"{checksum}  {archive.name}\n", encoding="utf-8")
    print(f"Verified {archive.name}: {len(files)} files, SHA-256 {checksum}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("version")
    pack = commands.add_parser("pack-mac")
    pack.add_argument("stage", type=Path)
    pack.add_argument("manifest", type=Path)
    pack.add_argument("archive", type=Path)
    check = commands.add_parser("verify")
    check.add_argument("stage", type=Path)
    check.add_argument("archive", type=Path)
    check.add_argument("platform", choices=["win-x64", "mac-arm64", "mac-x64"])
    args = parser.parse_args()
    if args.command == "version":
        print(version())
    elif args.command == "pack-mac":
        pack_mac(args.stage, args.manifest, args.archive)
    else:
        verify(args.stage, args.archive, args.platform)
