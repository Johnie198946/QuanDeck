import importlib.util
import contextlib
import io
import json
import os
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("publisher", Path(__file__).with_name("publish-installers.py"))
publisher = importlib.util.module_from_spec(spec)
spec.loader.exec_module(publisher)
SHA = "673365cd0e4b5e9372b03d954588cec22849b61f"
REPO = "Johnie198946/QuanDeck"


class PublishValidationTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.home = Path(self.temporary.name)
        self.previous = Path.cwd()
        os.chdir(self.home)
        self.fixtures = self.home / "fixtures"
        self.writes = []
        self.uploads = []
        self.published = False
        self.prerelease = True
        self.bad_digest = False
        self.wrong_tag = False
        self.version = "0.3.0"
        self.run = {"status": "completed", "conclusion": "success", "head_sha": SHA,
                    "path": ".github/workflows/desktop-installers.yml", "head_repository": {"full_name": REPO}, "html_url": "https://example.test/build"}
        self.jobs = []
        for label, platform, arch, extension in [("mac", "darwin", "arm64", "dmg"), ("win", "win32", "x64", "exe")]:
            directory = self.fixtures / f"QuanDeck-{label}-{arch}"
            directory.mkdir(parents=True)
            name = f"QuanDeck-0.3.0-{label}-{arch}{'-Setup' if label == 'win' else ''}.{extension}"
            installer = directory / name
            installer.write_bytes(f"test installer {label} {arch}".encode())
            manifest = {"sourceCommit": SHA, "sourceDirty": False, "version": "0.3.0", "artifacts": [{"file": name, "sha256": publisher.sha256(installer), "platform": platform, "arch": arch, "version": "0.3.0"}]}
            (directory / f"installer-manifest-{platform}-{arch}.json").write_text(json.dumps(manifest))
            check = {"ok": True, "installer": name, "launch": {"ok": True, "rendered": True, "version": "0.3.0", "platform": platform, "arch": arch, "renderer": "quandeck://app/", "bridge": {"authorized": 200, "unauthorized": 401}}}
            flags = ["dmgVerified", "applicationsLink", "copiedInstallation", "signatureVerified", "removedApplication"] if label == "mac" else ["installed", "uninstalled", "userDataPreserved"]
            check.update({key: True for key in flags})
            check_name = f"mac-install-check-{arch}.json" if label == "mac" else "windows-install-check.json"
            (directory / check_name).write_text(json.dumps(check))
            step = "Install, launch and remove macOS app" if label == "mac" else "Install, launch and uninstall Windows app"
            self.jobs.append({"name": f"{label} {arch}", "conclusion": "success", "steps": [{"name": step, "conclusion": "success"}]})
        self.environment = patch.dict(os.environ, {"GITHUB_REPOSITORY": REPO, "BUILD_RUN_ID": "43771415769", "SOURCE_SHA": SHA, "RELEASE_TAG": "v0.3.0", "GITHUB_STEP_SUMMARY": ""})
        self.environment.start()

    def tearDown(self):
        self.environment.stop()
        os.chdir(self.previous)
        self.temporary.cleanup()

    def fake_gh(self, *arguments, json_result=False):
        args = list(map(str, arguments))
        if args[:2] == ["run", "download"]:
            shutil.copytree(self.fixtures, Path(args[args.index("--dir") + 1]), dirs_exist_ok=True)
            return ""
        if args[:2] == ["release", "upload"]:
            self.writes.append("upload")
            self.uploads = [Path(file) for file in args[3:args.index("--clobber")]]
            return ""
        endpoint = args[1]
        if "/releases/" in endpoint and "--method" in args:
            self.assertIn("PATCH", args)
            self.assertIn(f"target_commitish={SHA}", args)
            self.assertIn(f"prerelease={str(self.prerelease).lower()}", args)
            self.assertIn(f"make_latest={str(not self.prerelease).lower()}", args)
            self.assertIn("draft=false", args)
            self.writes.append("publish")
            self.published = True
        if endpoint.endswith("/actions/runs/43771415769"):
            return self.run
        if "/jobs?" in endpoint:
            return {"jobs": self.jobs}
        if "/git/matching-refs/" in endpoint:
            return [{"ref": f"refs/tags/v{self.version}", "object": {"type": "commit", "sha": "a" * 40 if self.wrong_tag else SHA}}] if self.published or self.wrong_tag else []
        if "/assets?" in endpoint:
            return [{"name": file.name, "state": "uploaded", "size": file.stat().st_size, "digest": "sha256:" + ("0" * 64 if self.bad_digest else publisher.sha256(file))} for file in self.uploads]
        if "/releases?" in endpoint:
            return [[{"id": 123, "tag_name": f"v{self.version}", "draft": True, "prerelease": self.prerelease}]]
        if "/releases/" in endpoint:
            return {"id": 123, "tag_name": f"v{self.version}", "draft": not self.published, "prerelease": self.prerelease, "target_commitish": SHA, "html_url": "https://example.test/release"}
        raise AssertionError(f"Unexpected GitHub call: {args}")

    def test_stable_draft_becomes_latest_after_asset_verification(self):
        self.prerelease = False
        self.run_publish()
        self.assertEqual(self.writes, ["upload", "publish"])
        self.assertTrue(self.published)

    def run_publish(self):
        with patch.object(publisher, "gh", self.fake_gh), contextlib.redirect_stdout(io.StringIO()):
            publisher.main()

    def change_json(self, pattern, update):
        file = next(self.fixtures.rglob(pattern))
        value = json.loads(file.read_text())
        update(value)
        file.write_text(json.dumps(value))

    def assert_rejected_without_write(self):
        with self.assertRaises(RuntimeError):
            self.run_publish()
        self.assertEqual(self.writes, [])

    def use_version(self, version):
        for file in list(self.fixtures.rglob("*")):
            if not file.is_file():
                continue
            if file.suffix == ".json":
                file.write_text(file.read_text().replace(self.version, version))
            if self.version in file.name:
                file.rename(file.with_name(file.name.replace(self.version, version)))
        self.version = version
        os.environ["RELEASE_TAG"] = f"v{version}"

    def set_clean_startup(self, value):
        for file in self.fixtures.rglob("*install-check*.json"):
            content = json.loads(file.read_text())
            content["launch"]["cleanStartup"] = value
            file.write_text(json.dumps(content))

    def set_0170_checks(self):
        self.set_0140_checks()
        self.use_version("0.17.0")
        for job in self.jobs:
            job["steps"].append({"name": "Clean release audit", "conclusion": "success"})
        for file in self.fixtures.rglob("installer-manifest-*.json"):
            value = json.loads(file.read_text())
            value["cleanRelease"] = {"schema": 1, "policyVersion": 1, "ok": True, "packagedApplication": True,
                                     "repository": {"ok": True, "checkedFiles": 620}, "application": {"ok": True, "checkedFiles": 95}}
            file.write_text(json.dumps(value))

    def test_clean_release_requires_code_gate_and_packaged_scan(self):
        self.set_0170_checks()
        self.change_json("installer-manifest-darwin-arm64.json", lambda item: item["cleanRelease"].update(packagedApplication=False))
        self.assert_rejected_without_write()

    def test_clean_release_requires_successful_ci_step(self):
        self.set_0170_checks()
        self.jobs[0]["steps"] = [step for step in self.jobs[0]["steps"] if step["name"] != "Clean release audit"]
        self.assert_rejected_without_write()

    def test_clean_release_requires_repo_evidence(self):
        self.set_0170_checks()
        self.change_json("installer-manifest-darwin-arm64.json", lambda item: item.pop("cleanRelease"))
        self.assert_rejected_without_write()

    def test_public_evidence_omits_private_diagnostic_fields(self):
        self.set_0170_checks()
        self.change_json("mac-install-check-arm64.json", lambda item: item["launch"].update(
            knowledge={"ok": True, "externalCollection": True, "excerpt": "private text"}))
        self.change_json("installer-manifest-darwin-arm64.json", lambda item: item.update(localSourcePath="private-local-path", rawPrompt="private conversation"))
        self.change_json("mac-install-check-arm64.json", lambda item: item.update(projects=[{"title": "private project"}], installedAt="private-directory"))
        self.run_publish()
        evidence = Path("output/publish/verification.json").read_text()
        self.assertNotIn("private", evidence)
        record = json.loads(evidence)
        mac = next(item for item in record["installers"] if item["nativeCheck"]["launch"]["platform"] == "darwin")
        self.assertEqual(mac["nativeCheck"]["launch"]["knowledge"], {"ok": True, "externalCollection": True})
        self.assertTrue(all(item["manifest"]["cleanRelease"]["ok"] for item in record["installers"]))

    def test_future_release_rejects_unexpected_intel_artifact(self):
        (self.fixtures / "QuanDeck-mac-x64").mkdir()
        self.assert_rejected_without_write()

    def test_future_release_still_requires_windows_native_job(self):
        self.jobs = [job for job in self.jobs if job["name"] != "win x64"]
        self.assert_rejected_without_write()

    def test_success_publishes_two_installers_and_two_verification_files(self):
        self.run_publish()
        self.assertEqual(self.writes, ["upload", "publish"])
        self.assertEqual(len(self.uploads), 4)
        record = json.loads(Path("output/publish/verification.json").read_text())
        self.assertEqual(record["sourceCommit"], SHA)
        self.assertEqual(len(record["installers"]), 2)

    def test_wrong_build_sha_rejected(self):
        self.run["head_sha"] = "a" * 40
        self.assert_rejected_without_write()

    def set_060_checks(self):
        self.use_version("0.6.0")
        self.set_clean_startup(True)
        for file in self.fixtures.rglob("*install-check*.json"):
            content = json.loads(file.read_text())
            content["launch"]["collaboration"] = dict.fromkeys(["ok", "humanTask", "reviewRequired", "contextPreserved", "immutableHistory", "rendered"], True)
            content["launch"]["collaboration"]["storage"] = "sqlite"
            content["launch"]["intelligence"] = dict.fromkeys(["ok", "rawInputPreserved", "manualBypassesAI", "noFakeTaskSession", "originalNavigation"], True)
            file.write_text(json.dumps(content))

    def test_060_requires_new_native_functional_checks_on_every_platform(self):
        self.set_060_checks()
        self.change_json("windows-install-check.json", lambda item: item["launch"]["intelligence"].update(rawInputPreserved=False))
        self.assert_rejected_without_write()

    def test_060_rejects_missing_sqlite_integrity_evidence(self):
        self.set_060_checks()
        self.change_json("mac-install-check-arm64.json", lambda item: item["launch"]["collaboration"].pop("immutableHistory"))
        self.assert_rejected_without_write()

    def test_060_rejects_old_context_budget_receipt(self):
        self.set_060_checks()
        self.change_json("windows-install-check.json", lambda item: (item["launch"]["collaboration"].pop("contextPreserved"), item["launch"]["collaboration"].update(boundedContext=True)))
        self.assert_rejected_without_write()

    def test_060_publishes_after_all_native_regressions_pass(self):
        self.set_060_checks()
        self.run_publish()
        self.assertEqual(self.writes, ["upload", "publish"])

    def set_061_checks(self):
        self.set_060_checks()
        self.use_version("0.6.1")
        next(job for job in self.jobs if job["name"] == "win x64")["steps"].append({"name": "Verify Windows DSH Desktop launcher", "conclusion": "success"})
        (self.fixtures / "QuanDeck-win-x64" / "dsh-launcher-install-check.json").write_text(json.dumps({"ok": True, "checks": ["launcher", "same process only"]}))

    def test_061_requires_windows_launcher_job_and_evidence(self):
        self.set_061_checks()
        next(job for job in self.jobs if job["name"] == "win x64")["steps"][-1]["conclusion"] = "skipped"
        self.assert_rejected_without_write()
        next(job for job in self.jobs if job["name"] == "win x64")["steps"][-1]["conclusion"] = "success"
        self.change_json("dsh-launcher-install-check.json", lambda item: item.update(ok=False))
        self.assert_rejected_without_write()

    def test_061_preserves_verified_dsh_launcher_evidence(self):
        self.set_061_checks()
        self.run_publish()
        record = json.loads(Path("output/publish/verification.json").read_text())
        windows = next(item for item in record["installers"] if item["file"].endswith(".exe"))
        self.assertTrue(windows["nativeCheck"]["dshDesktopLauncher"]["ok"])

    def set_071_checks(self):
        self.set_070_checks()
        self.use_version("0.7.1")
        for file in self.fixtures.rglob("*install-check*.json"):
            content = json.loads(file.read_text())
            if "launch" not in content:
                continue
            content["launch"]["taskAttachments"] = dict.fromkeys(["ok", "ipcUpload", "persisted", "reopenedBytes", "projectIsolation", "agentReadable", "detachPreservesBytes", "rendered"], True)
            file.write_text(json.dumps(content))

    def test_071_requires_persisted_attachment_bytes_on_each_platform(self):
        self.set_071_checks()
        self.change_json("windows-install-check.json", lambda item: item["launch"]["taskAttachments"].update(reopenedBytes=False))
        self.assert_rejected_without_write()

    def test_071_rejects_missing_project_isolation_evidence(self):
        self.set_071_checks()
        self.change_json("mac-install-check-arm64.json", lambda item: item["launch"]["taskAttachments"].pop("projectIsolation"))
        self.assert_rejected_without_write()

    def test_071_publishes_after_native_attachment_checks_pass(self):
        self.set_071_checks()
        self.run_publish()
        record = json.loads(Path("output/publish/verification.json").read_text())
        self.assertTrue(all(item["nativeCheck"]["launch"]["taskAttachments"]["ok"] for item in record["installers"]))

    def set_070_checks(self):
        self.set_061_checks()
        self.use_version("0.7.0")
        for file in self.fixtures.rglob("*install-check*.json"):
            content = json.loads(file.read_text())
            if "launch" in content:
                content["launch"]["integration"] = dict.fromkeys(["ok", "versionedMerge", "sourcePreserved", "casProtected", "taskLookup", "rendered", "immutableHistory"], True)
                file.write_text(json.dumps(content))

    def test_070_rejects_missing_merge_integrity_check_before_upload(self):
        self.set_070_checks()
        self.change_json("windows-install-check.json", lambda item: item["launch"]["integration"].pop("sourcePreserved"))
        self.assert_rejected_without_write()

    def test_070_preserves_merge_native_evidence_on_every_platform(self):
        self.set_070_checks()
        self.run_publish()
        record = json.loads(Path("output/publish/verification.json").read_text())
        self.assertTrue(all(item["nativeCheck"]["launch"]["integration"]["versionedMerge"] for item in record["installers"]))

    def set_080_checks(self):
        self.set_071_checks()
        self.use_version("0.8.0")
        for file in self.fixtures.rglob("*install-check*.json"):
            content = json.loads(file.read_text())
            if "launch" in content:
                content["launch"]["maintenance"] = {**dict.fromkeys(["ok", "ipcExport", "ipcRepair", "ipcErasePreview", "ipcInvalidEraseRejected", "isolatedErasure", "restoredErasureReplay"], True), "nativeConfirmationBypassed": False, "usesUserData": False}
                file.write_text(json.dumps(content))

    def test_080_rejects_missing_restore_erasure_evidence(self):
        self.set_080_checks()
        self.change_json("windows-install-check.json", lambda item: item["launch"]["maintenance"].pop("restoredErasureReplay"))
        self.assert_rejected_without_write()

    def test_080_publishes_only_isolated_maintenance_checks(self):
        self.set_080_checks()
        self.run_publish()
        self.assertTrue(self.published)

    def set_0110_checks(self):
        self.set_080_checks()
        self.use_version("0.11.0")
        for file in self.fixtures.rglob("*install-check*.json"):
            content = json.loads(file.read_text())
            if "launch" in content:
                content["launch"]["goalDelivery"] = {**dict.fromkeys(["ok", "projectDirection", "outlinePersisted", "noSyntheticTask", "partialAssembly", "candidateNotAccepted", "rendered"], True), "declaredSlots": 2}
                file.write_text(json.dumps(content))

    def test_0110_rejects_missing_goal_map_evidence(self):
        self.set_0110_checks()
        self.change_json("windows-install-check.json", lambda item: item["launch"]["goalDelivery"].pop("candidateNotAccepted"))
        self.assert_rejected_without_write()

    def test_0110_preserves_partial_map_native_evidence(self):
        self.set_0110_checks()
        self.run_publish()
        record = json.loads(Path("output/publish/verification.json").read_text())
        self.assertTrue(all(item["nativeCheck"]["launch"]["goalDelivery"]["partialAssembly"] for item in record["installers"]))

    def set_0111_checks(self):
        self.set_0110_checks()
        self.use_version("0.11.1")
        for file in self.fixtures.rglob("*install-check*.json"):
            content = json.loads(file.read_text())
            if "launch" in content:
                content["launch"]["goalDelivery"].update(
                    declaredSlots=3, explicitEmptyPreserved=True, partialTaskIncomplete=True)
                file.write_text(json.dumps(content))

    def test_0111_preserves_three_slot_and_partial_task_evidence_on_both_platforms(self):
        self.set_0111_checks()
        self.run_publish()
        self.assertEqual(self.writes, ["upload", "publish"])
        record = json.loads(Path("output/publish/verification.json").read_text())
        for item in record["installers"]:
            goal = item["nativeCheck"]["launch"]["goalDelivery"]
            self.assertEqual(goal["declaredSlots"], 3)
            self.assertIs(goal["explicitEmptyPreserved"], True)
            self.assertIs(goal["partialTaskIncomplete"], True)
            self.assertIs(goal["candidateNotAccepted"], True)

    def test_0111_cannot_downgrade_to_0110_two_slot_evidence(self):
        self.set_0110_checks()
        self.use_version("0.11.1")
        self.assert_rejected_without_write()

    def test_0111_requires_exact_integer_three_slots_on_each_platform(self):
        self.set_0111_checks()
        for pattern in ["mac-install-check-arm64.json", "windows-install-check.json"]:
            for invalid in [2, 4, 0, None, "3", 3.0, True]:
                with self.subTest(platform=pattern, declaredSlots=invalid):
                    self.change_json(pattern, lambda item: item["launch"]["goalDelivery"].update(declaredSlots=invalid))
                    self.assert_rejected_without_write()
            self.change_json(pattern, lambda item: item["launch"]["goalDelivery"].update(declaredSlots=3))

    def test_0111_rejects_missing_failed_or_truthy_safety_evidence_before_upload(self):
        self.set_0111_checks()
        for pattern in ["mac-install-check-arm64.json", "windows-install-check.json"]:
            for field in ["explicitEmptyPreserved", "partialTaskIncomplete", "candidateNotAccepted"]:
                with self.subTest(platform=pattern, field=field, value="missing"):
                    self.change_json(pattern, lambda item: item["launch"]["goalDelivery"].pop(field))
                    self.assert_rejected_without_write()
                for invalid in [False, None, 1, "true"]:
                    with self.subTest(platform=pattern, field=field, value=invalid):
                        self.change_json(pattern, lambda item: item["launch"]["goalDelivery"].update({field: invalid}))
                        self.assert_rejected_without_write()
                self.change_json(pattern, lambda item: item["launch"]["goalDelivery"].update({field: True}))

    def test_future_versions_keep_three_slot_contract(self):
        self.set_0111_checks()
        self.use_version("0.12.0")
        self.run_publish()
        self.assertEqual(self.writes, ["upload", "publish"])

    def test_future_versions_cannot_fall_back_to_two_slot_contract(self):
        self.set_0110_checks()
        self.use_version("0.12.0")
        self.assert_rejected_without_write()

    def set_0140_checks(self):
        self.set_0111_checks()
        self.use_version("0.14.0")
        for file in self.fixtures.rglob("*install-check*.json"):
            content = json.loads(file.read_text())
            if "launch" in content:
                goal = content["launch"]["goalDelivery"]
                goal.pop("noSyntheticTask")
                goal.update(strictContract=True, contributionTasks=2, assemblyTasks=3,
                            partialAcceptanceRejected=True)
                file.write_text(json.dumps(content))

    def test_0140_accepts_strict_native_evidence_without_obsolete_flag(self):
        self.set_0140_checks()
        self.run_publish()
        self.assertEqual(self.writes, ["upload", "publish"])
        record = json.loads(Path("output/publish/verification.json").read_text())
        for item in record["installers"]:
            goal = item["nativeCheck"]["launch"]["goalDelivery"]
            self.assertNotIn("noSyntheticTask", goal)
            self.assertIs(goal["strictContract"], True)
            self.assertIs(goal["partialAcceptanceRejected"], True)
            self.assertEqual(goal["contributionTasks"], 2)
            self.assertEqual(goal["assemblyTasks"], 3)

    def test_0140_rejects_old_native_evidence_before_upload(self):
        self.set_0111_checks()
        self.use_version("0.14.0")
        self.assert_rejected_without_write()

    def test_0140_requires_exact_integer_task_counts_on_both_platforms(self):
        self.set_0140_checks()
        for pattern in ["mac-install-check-arm64.json", "windows-install-check.json"]:
            for field, expected in [("contributionTasks", 2), ("assemblyTasks", 3)]:
                with self.subTest(platform=pattern, field=field, value="missing"):
                    self.change_json(pattern, lambda item: item["launch"]["goalDelivery"].pop(field))
                    self.assert_rejected_without_write()
                for invalid in [0, expected-1, expected+1, None, str(expected), float(expected), True]:
                    with self.subTest(platform=pattern, field=field, value=invalid):
                        self.change_json(pattern, lambda item: item["launch"]["goalDelivery"].update({field: invalid}))
                        self.assert_rejected_without_write()
                self.change_json(pattern, lambda item: item["launch"]["goalDelivery"].update({field: expected}))

    def test_0140_requires_new_and_existing_boolean_safety_checks_on_both_platforms(self):
        self.set_0140_checks()
        for pattern in ["mac-install-check-arm64.json", "windows-install-check.json"]:
            for field in ["strictContract", "partialAcceptanceRejected", "ok", "projectDirection",
                          "outlinePersisted", "partialAssembly", "candidateNotAccepted", "rendered",
                          "explicitEmptyPreserved", "partialTaskIncomplete"]:
                with self.subTest(platform=pattern, field=field, value="missing"):
                    self.change_json(pattern, lambda item: item["launch"]["goalDelivery"].pop(field))
                    self.assert_rejected_without_write()
                for invalid in [False, None, 1, "true"]:
                    with self.subTest(platform=pattern, field=field, value=invalid):
                        self.change_json(pattern, lambda item: item["launch"]["goalDelivery"].update({field: invalid}))
                        self.assert_rejected_without_write()
                self.change_json(pattern, lambda item: item["launch"]["goalDelivery"].update({field: True}))

    def test_0140_still_requires_exact_three_declared_outputs(self):
        self.set_0140_checks()
        for pattern in ["mac-install-check-arm64.json", "windows-install-check.json"]:
            for invalid in [2, 4, None, "3", 3.0, True]:
                with self.subTest(platform=pattern, declaredSlots=invalid):
                    self.change_json(pattern, lambda item: item["launch"]["goalDelivery"].update(declaredSlots=invalid))
                    self.assert_rejected_without_write()
            self.change_json(pattern, lambda item: item["launch"]["goalDelivery"].update(declaredSlots=3))

    def test_0130_preserves_legacy_no_synthetic_task_check(self):
        self.set_0111_checks()
        self.use_version("0.13.0")
        self.change_json("windows-install-check.json", lambda item: item["launch"]["goalDelivery"].pop("noSyntheticTask"))
        self.assert_rejected_without_write()
        self.change_json("windows-install-check.json", lambda item: item["launch"]["goalDelivery"].update(noSyntheticTask=True))
        self.run_publish()
        self.assertEqual(self.writes, ["upload", "publish"])

    def test_0140_prerelease_uses_strict_contract(self):
        self.set_0140_checks()
        self.use_version("0.14.0-rc.1")
        self.run_publish()
        self.assertEqual(self.writes, ["upload", "publish"])

    def test_future_versions_cannot_downgrade_strict_contract(self):
        self.set_0111_checks()
        self.use_version("0.15.0")
        self.assert_rejected_without_write()

    def test_failed_native_ci_step_rejected(self):
        next(job for job in self.jobs if job["name"] == "win x64")["steps"][0]["conclusion"] = "failure"
        self.assert_rejected_without_write()

    def test_dirty_build_rejected(self):
        self.change_json("installer-manifest-darwin-arm64.json", lambda item: item.update(sourceDirty=True))
        self.assert_rejected_without_write()

    def test_corrupt_installer_rejected(self):
        next(self.fixtures.rglob("*.exe")).write_bytes(b"tampered")
        self.assert_rejected_without_write()

    def test_wrong_native_architecture_rejected(self):
        self.change_json("mac-install-check-arm64.json", lambda item: item["launch"].update(arch="x64"))
        self.assert_rejected_without_write()

    def test_missing_native_uninstall_check_rejected(self):
        self.change_json("windows-install-check.json", lambda item: item.update(uninstalled=False))
        self.assert_rejected_without_write()

    def test_existing_tag_at_other_commit_rejected(self):
        self.wrong_tag = True
        self.assert_rejected_without_write()

    def test_bad_uploaded_digest_prevents_publication(self):
        self.bad_digest = True
        with self.assertRaises(RuntimeError):
            self.run_publish()
        self.assertEqual(self.writes, ["upload"])

    def test_shell_metacharacters_rejected_before_github(self):
        with patch.dict(os.environ, {"BUILD_RUN_ID": "43771415769; echo unsafe"}), patch.object(publisher, "gh", side_effect=AssertionError("No GitHub call allowed")):
            with self.assertRaises(RuntimeError):
                publisher.main()

    def test_040_rejects_missing_fresh_installation_check(self):
        self.use_version("0.4.0")
        self.assert_rejected_without_write()

    def test_040_rejects_failed_fresh_installation_check(self):
        self.use_version("0.4.0")
        self.set_clean_startup(False)
        self.assert_rejected_without_write()

    def test_040_rejects_truthy_non_boolean_fresh_installation_check(self):
        self.use_version("0.4.0")
        self.set_clean_startup(1)
        self.assert_rejected_without_write()

    def test_040_publishes_only_after_all_platforms_have_clean_startup(self):
        self.use_version("0.4.0")
        self.set_clean_startup(True)
        self.run_publish()
        self.assertEqual(self.writes, ["upload", "publish"])
        record = json.loads(Path("output/publish/verification.json").read_text())
        self.assertEqual(record["version"], "0.4.0")
        self.assertTrue(all(item["nativeCheck"]["launch"]["cleanStartup"] is True for item in record["installers"]))

    def test_future_versions_also_require_clean_startup(self):
        self.use_version("1.0.0")
        self.assert_rejected_without_write()


if __name__ == "__main__":
    unittest.main()
