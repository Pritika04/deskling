## Deskling 0.1.14

- Added **Settings → Start Deskling when I sign in**. Enable it once to have your buddy open automatically after signing in, including after a computer restart. Turn it off anytime.
- Windows and Mac use system login items. Linux uses a per-user desktop autostart entry and preserves the original AppImage path.
- Startup settings reflect changes made in your operating system. Mac approval requirements and registration failures are explained in Settings.
- Development builds and isolated app checks never register Deskling to start automatically.

Windows users can download and install this update from Settings. Mac users should download the matching DMG, quit Deskling, drag the new app into Applications, and choose **Replace**. Saved buddy data, habits, coins, and accessories are stored separately and stay with you. Linux updates remain manual.

Choose arm64 for Apple Silicon Macs (M-series) or x64 for Intel Macs. Mac builds are ad-hoc signed without Apple notarization; see [Apple's opening instructions](https://support.apple.com/en-us/102445) if blocked. Windows installers are unsigned. Linux x64 requires X11/XWayland; native Wayland and ARM Linux are not supported.

All native builds and packaged-app checks pass before publication. Per-platform SHA-256 manifests are attached with the downloads.
