import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import publish_release as release


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        directory = Path(temporary.name)
        for platform in release.PLATFORMS:
            archive = directory / f"MyDesk-1.2.3-{platform}.zip"
            archive.write_bytes(platform.encode())
            archive.with_suffix(".sha256").write_text(
                f"{release.digest(archive)}  {archive.name}\n", encoding="utf-8")
        self.directory = directory
        self.files = release.expected_files("1.2.3", directory)
        self.assets = [
            {"name": name, "size": value[0].stat().st_size,
             "digest": "sha256:" + value[1], "state": "uploaded"}
            for name, value in self.files.items()
        ]
        self.commit = "a" * 40

    def github_reply(self, *args, **kwargs):
        return subprocess.CompletedProcess(args, 0, stdout=self.commit + "\n", stderr="")

    def test_corrupt_checksum_is_rejected(self):
        checksum = self.directory / "MyDesk-1.2.3-mac-x64.sha256"
        checksum.write_text("invalid", encoding="utf-8")
        with self.assertRaisesRegex(RuntimeError, "Invalid checksum"):
            release.expected_files("1.2.3", self.directory)

    def test_release_highlights_only_use_the_requested_version(self):
        readme = ("# MyDesk\n\n## 1.2.3에서 달라진 점\n\n- Mac 홈\n- 앱 선택\n"
                  "\n## 1.2.2에서 달라진 점\n- 이전 버전\n\n## 설치\n")
        self.assertEqual(release.release_highlights("1.2.3", readme),
                         "## 1.2.3에서 달라진 점\n\n- Mac 홈\n- 앱 선택\n\n")
        self.assertEqual(release.release_highlights("1.2.4", readme), "")

    def test_new_release_is_created_as_draft_then_published(self):
        draft = {"isDraft": True, "body": release.MARKER, "assets": []}
        complete = {**draft, "assets": self.assets}
        published = {**complete, "isDraft": False}
        with patch.object(release, "gh", side_effect=self.github_reply) as gh, \
                patch.object(release, "release_view", side_effect=[None, draft, complete, published]):
            release.publish("owner/repo", "1.2.3", self.commit, self.files)
        commands = [call.args for call in gh.call_args_list]
        self.assertIn("--draft", commands[1])
        self.assertIn("--verify-tag", commands[1])
        self.assertEqual(sum(command[:2] == ("release", "upload") for command in commands), 6)
        self.assertEqual(commands[-1][:3], ("release", "edit", "v1.2.3"))

    def test_published_complete_release_is_preserved(self):
        published = {"isDraft": False, "body": "", "assets": self.assets}
        with patch.object(release, "gh", side_effect=self.github_reply) as gh, \
                patch.object(release, "release_view", return_value=published), \
                patch.object(release, "verify_existing") as verify:
            release.publish("owner/repo", "1.2.3", self.commit, self.files)
        gh.assert_called_once()  # Tag check only; no upload or edit.
        verify.assert_called_once()

    def test_owned_draft_retry_replaces_only_mismatched_asset(self):
        bad = {**self.assets[0], "digest": "sha256:" + "0" * 64}
        draft = {"isDraft": True, "body": release.MARKER, "assets": [bad, *self.assets[1:]]}
        complete = {**draft, "assets": self.assets}
        with patch.object(release, "gh", side_effect=self.github_reply) as gh, \
                patch.object(release, "release_view", side_effect=[draft, complete, {**complete, "isDraft": False}]):
            release.publish("owner/repo", "1.2.3", self.commit, self.files)
        uploads = [call.args for call in gh.call_args_list if call.args[:2] == ("release", "upload")]
        self.assertEqual(len(uploads), 1)
        self.assertIn("--clobber", uploads[0])
        self.assertTrue(uploads[0][3].endswith(bad["name"]))

    def test_unowned_draft_or_published_conflict_is_rejected(self):
        conflict = {**self.assets[0], "digest": "sha256:" + "0" * 64}
        for draft in (True, False):
            with self.subTest(draft=draft), patch.object(release, "gh", side_effect=self.github_reply) as gh, \
                    patch.object(release, "release_view",
                                 return_value={"isDraft": draft, "body": "", "assets": [conflict]}):
                with self.assertRaisesRegex(RuntimeError, "Existing release assets differ"):
                    release.publish("owner/repo", "1.2.3", self.commit, self.files)
                gh.assert_called_once()

    def test_changed_tag_is_rejected_before_release_access(self):
        with patch.object(release, "gh", side_effect=self.github_reply), \
                patch.object(release, "release_view") as view:
            with self.assertRaisesRegex(RuntimeError, "Release tag no longer points"):
                release.publish("owner/repo", "1.2.3", "b" * 40, self.files)
        view.assert_not_called()


if __name__ == "__main__":
    unittest.main()
