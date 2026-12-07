# Foonpod Project Notes

## Versioning & Releases

- Releases are managed with `foonver` (`make release` runs `foonver auto --push`).
- **Breaking changes / Android client compatibility**: Any backend or API change where running an older Android client against the new backend would cause problems (e.g., incompatible API/sync changes or removed endpoints) **must** be marked as a breaking change in the commit message (e.g., `feat!:` / `fix!:` or a `BREAKING CHANGE:` footer) so `foonver` bumps the **major** version. Routine backward-compatible Android app features do **not** need a breaking change marker.
