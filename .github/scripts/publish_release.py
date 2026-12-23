"""Validate all three platform archives and, on a version tag, publish them."""

import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import tempfile

PLATFORMS = ("win-x64", "mac-arm64", "mac-x64")
MARKER = "<!-- mydesk-automatic-release -->"


def release_highlights(version, readme):
    """Include only the changelog section for this tag, if present."""
    heading = f"## {version}에서 달라진 점"
    lines = readme.splitlines()
    if heading not in lines:
        return ""
    section = []
    for line in lines[lines.index(heading) + 1:]:
        if line.startswith(("# ", "## ")):
            break
        section.append(line)
    body = "\n".join(section).strip()
    return f"{heading}\n\n{body}\n\n" if body else ""


def digest(path):
    result = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            result.update(chunk)
    return result.hexdigest()


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def expected_files(version, directory):
    files = {}
    for platform in PLATFORMS:
        archive = directory / f"MyDesk-{version}-{platform}.zip"
        checksum = archive.with_suffix(".sha256")
        require(archive.is_file() and checksum.is_file(), f"Missing artifacts for {platform}")
        actual = digest(archive)
        require(checksum.read_text(encoding="utf-8").split() == [actual, archive.name],
                f"Invalid checksum for {archive.name}")
        files[archive.name] = (archive, actual)
        files[checksum.name] = (checksum, digest(checksum))
    require({file.name for file in directory.iterdir() if file.is_file()} == set(files),
            "Unexpected release artifact files")
    return files


def gh(*arguments, check=True):
    result = subprocess.run(["gh", *arguments], text=True, capture_output=True)
    if check and result.returncode:
        raise RuntimeError(f"gh {arguments[0]} {arguments[1]} failed: {result.stderr.strip()}")
    return result


def release_view(repo, tag, check=True):
    result = gh("release", "view", tag, "--repo", repo, "--json", "isDraft,body,assets", check=check)
    return json.loads(result.stdout) if result.returncode == 0 else None


def assets_by_name(release):
    return {asset["name"]: asset for asset in release["assets"]}


def matches(asset, file_info):
    path, checksum = file_info
    return (asset.get("state") == "uploaded" and asset.get("size") == path.stat().st_size
            and asset.get("digest") == "sha256:" + checksum)


def verify_existing(repo, tag, version, assets):
    """An already published release is preserved if its own checksums are valid."""
    with tempfile.TemporaryDirectory() as temp:
        folder = Path(temp)
        gh("release", "download", tag, "--repo", repo,
           "--pattern", f"MyDesk-{version}-*.sha256", "--dir", temp)
        for platform in PLATFORMS:
            name = f"MyDesk-{version}-{platform}.zip"
            checksum = folder / name.replace(".zip", ".sha256")
            require(checksum.is_file(), f"Missing published checksum for {name}")
            recorded = checksum.read_text(encoding="utf-8").split()
            require(len(recorded) == 2 and re.fullmatch(r"[a-f0-9]{64}", recorded[0])
                    and recorded[1] == name, f"Invalid published checksum for {name}")
            require(matches(assets[checksum.name], (checksum, digest(checksum)))
                    and assets[name].get("state") == "uploaded"
                    and assets[name].get("digest") == "sha256:" + recorded[0],
                    f"Published checksum does not match {name}")


def publish(repo, version, commit, files):
    tag = "v" + version
    tagged_commit = gh("api", f"repos/{repo}/commits/{tag}", "--jq", ".sha").stdout.strip()
    require(tagged_commit == commit, "Release tag no longer points to the built commit")
    release = release_view(repo, tag, check=False)
    if release is None:
        readme = Path(__file__).resolve().parents[2] / "README.md"
        changes = release_highlights(version, readme.read_text(encoding="utf-8"))
        notes = f""" {MARKER}

Windows x64, Apple Silicon Mac 및 Intel Mac용 MyDesk {version}입니다.

{changes}운영체제에 맞는 ZIP을 내려받아 모두 압축을 푼 뒤 Windows에서는
`MyDesk.exe` 또는 `MyDesk Wireless.cmd`, Mac에서는 `MyDesk Wireless.command`를 실행합니다.
Windows는 .NET Framework 4.8 및 WebView2 런타임이 필요합니다.

각 플랫폼의 빌드, 패키지 무결성 및 무선 자동 테스트를 확인했습니다.
실제 휴대 기기 연결 검증 범위는 [무선 시작 안내](https://github.com/{repo}/blob/{tag}/WIRELESS.md)를 참고하세요.
Windows 실행 파일과 Mac 패키지에는 MyDesk 자체 코드 서명·공증이 적용되지 않았습니다.
각 ZIP의 SHA-256 파일을 함께 제공합니다.
"""
        gh("release", "create", tag, "--repo", repo, "--verify-tag", "--draft",
           "--title", f"MyDesk {version} · Windows 및 macOS", "--notes", notes.strip(),
           "--generate-notes")
        release = release_view(repo, tag)

    assets = assets_by_name(release)
    if not release["isDraft"] and set(files) <= set(assets):
        verify_existing(repo, tag, version, assets)
        print(f"{tag} already published with verified files; preserving existing release")
        return

    owned_draft = release["isDraft"] and MARKER in (release.get("body") or "")
    # Check all conflicts before uploading anything. Only our own draft can replace partial uploads.
    conflicts = [name for name, value in files.items() if name in assets and not matches(assets[name], value)]
    require(not conflicts or owned_draft, "Existing release assets differ: " + ", ".join(conflicts))
    for name, info in files.items():
        if name in assets and matches(assets[name], info):
            continue
        arguments = ["release", "upload", tag, str(info[0]), "--repo", repo]
        if name in assets:
            arguments.append("--clobber")
        gh(*arguments)

    updated = release_view(repo, tag)
    final_assets = assets_by_name(updated)
    require(all(name in final_assets and matches(final_assets[name], info) for name, info in files.items()),
            "Uploaded asset digests or sizes differ; release cannot be published")
    if updated["isDraft"]:
        gh("release", "edit", tag, "--repo", repo, "--draft=false")
    require(not release_view(repo, tag)["isDraft"], "Release is still a draft")
    print(f"Published and verified https://github.com/{repo}/releases/tag/{tag}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("version")
    parser.add_argument("directory", type=Path)
    parser.add_argument("--publish", action="store_true")
    parser.add_argument("--repo")
    parser.add_argument("--commit")
    args = parser.parse_args()
    require(re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", args.version), "Invalid release version")
    files = expected_files(args.version, args.directory)
    print("Verified artifacts: " + ", ".join(files))
    if args.publish:
        require(args.repo and args.commit, "Publishing requires the repository and commit")
        publish(args.repo, args.version, args.commit, files)
