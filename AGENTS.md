# Foonpod Project Notes

## Versioning & Releases

- Releases are managed with `foonver` (`make release` runs `foonver auto --push`).
- **Breaking changes / Android app updates**: Any change that requires updating the Android app (e.g., new/changed Android features, Room schema changes, or API changes that the Android app needs to be rebuilt for) **must** be marked as a breaking change in the commit message (e.g., `feat!:` / `fix!:` or a `BREAKING CHANGE:` footer) so `foonver` bumps the **major** version.
