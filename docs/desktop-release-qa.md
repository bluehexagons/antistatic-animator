# Animator desktop release QA

Test the extracted archive on the intended Windows, Linux or macOS desktop. Use the
release candidate's locked dependencies and an interactive session. Record the
Animator revision, Electron version, OS and architecture, archive SHA-256, and
each check's outcome in ignored `local-artifacts/`.

## Prepare the Windows x64 archive

Run from the Animator root in PowerShell with a compatible Node version. For
hosted validation, use an authenticated GitHub CLI and the successful Release
workflow run for the intended revision. To rehearse the hosted build from
`main`, run `gh workflow run release.yml --ref main`.

```powershell
$runId = '<Release workflow run ID>'
$run = "local-artifacts/desktop-qa-$runId"
gh run view $runId --json headSha,conclusion,url
gh run download $runId --name win32-x64-archive --dir "$run/download"
$zip = Get-ChildItem -LiteralPath "$run/download" -File -Filter '*.zip'
Get-FileHash -LiteralPath $zip.FullName -Algorithm SHA256
Expand-Archive -LiteralPath $zip.FullName -DestinationPath "$run/Extracted – Animator"
```

Confirm `headSha` matches the intended revision and `conclusion` is `success`
before downloading. Record the workflow run URL and the hash of the downloaded
ZIP. For a local rehearsal, build the archive in a new output directory:

```powershell
npm.cmd ci
npm.cmd run check
$run = 'local-artifacts/desktop-qa'
npm.cmd run dist -- --platform=win32 --arch=x64 --out=$run/package
npm.cmd run package -- --platform=win32 --arch=x64 --out=$run/package
$zip = Get-ChildItem "$run/package/archives/*.zip"
Get-FileHash -LiteralPath $zip.FullName -Algorithm SHA256
Expand-Archive -LiteralPath $zip.FullName -DestinationPath "$run/Extracted Animator"
```

Use the packaged `version` file to confirm the Electron version. If the shell
was started by Electron and inherited `ELECTRON_RUN_AS_NODE=1`, clear that
variable in the test shell before launching. Start the executable from a
different working directory with a fresh `--user-data-dir=<absolute path>`.
Use a disposable copy of game data for editor changes. Include spaces and
non-ASCII characters in both the extracted and project paths.

## Desktop notices and library sources

- [ ] Check the extracted Windows and Linux releases for Electron's `LICENSE`
      and `LICENSES.chromium.html`. Compare `resources/LICENSE`,
      `resources/LICENSE.shared.md`, `resources/NOTICE.easing.txt` and
      `resources/licenses.md` with the same files from the web build. Confirm
      they are readable without extracting `app.asar`.
- [ ] Check which libraries the locked Electron runtime actually distributes
      on each platform. In particular, locate `ffmpeg.dll` or `libffmpeg.so`.
      Record the Electron and Chromium revisions, corresponding FFmpeg source
      revision, build configuration and patches. Verify the applicable
      [FFmpeg license](https://ffmpeg.org/legal.html), library replacement
      and access to the matching source from the release download.
      Animator currently publishes desktop archives without a separate
      Electron library source download. The Chromium notice list alone
      does not identify which binaries each platform ships.

For Electron 45.8.2, [Electron's dependencies](https://github.com/electron/electron/blob/v45.8.2/DEPS)
select Chromium 156.0.8078.159. Its [dependency list](https://chromium.googlesource.com/chromium/src/+/refs/tags/156.0.8078.159/DEPS)
pins FFmpeg to `9db86ce5b5b454dfc96c435f9f0723012980c37f`. Include
[Electron's FFmpeg patches](https://github.com/electron/electron/tree/v45.8.2/patches/ffmpeg)
when tracing that build. Recheck these pins on every Electron update.

## Desktop smoke

- [ ] The packaged window loads the editor and the source picker. Use **Open
      game directory** to select the disposable project in the native folder picker.
      Confirm that character files and their animation lists load.
- [ ] Open the source picker again and cancel the native dialog. Confirm that
      the previously selected project and open file are still available.
- [ ] In **Stages**, open a valid JSONC stage with a comment, edit a field such
      as a blast bound, then try switching to a second disposable project. Cancel
      the discard prompt and confirm the edit and original project are still
      selected. Use **Save** and confirm the new value and comment on disk. On
      reopening the editor with the same profile, confirm the project is restored
      and the stage opens with the saved value.
- [ ] With the stage open, replace its file externally. Wait for **Reload
      changed**, confirm **Save** is disabled, and reload to see the new value.
- [ ] In **Stages**, press **+**, name a stage and create it. Confirm the file
      appears in the project and opens.
- [ ] Make an edit and close the window. Choose **Keep editing** and confirm the
      edit, and any running game session, are still there. Close again and choose
      **Discard edits** to exit.
- [ ] Open the adjacent Antistatic checkout and start a headless session in
      **Game tools**. Run an observation, stop the session, and close Animator.
      Confirm its game process exits. Use the source Node version and native build
      prerequisites for the selected game revision.
- [ ] Start Agent Play again and close Animator during startup. Check that the
      runner and engine worker both exit. Reopen Animator and confirm a fresh
      session reaches readiness and accepts an observation.
- [ ] On Windows, use **Launch Game** with an Antistatic source checkout and
      a wired pad. Use **Stop Game** and confirm the source runner and engine
      exit. Confirm the controller still responds in `joy.cpl`.

Run the same desktop smoke on a macOS target with its candidate app bundle.
The [release workflow](../.github/workflows/release.yml) currently produces
Windows and Linux archives. See [stage authoring QA](stage-authoring-qa.md) for
the broader editing and game parity checks.
