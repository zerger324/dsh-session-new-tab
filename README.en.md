# Session New Tab

[简体中文](README.md)

Select “Open in new tab” from a session row’s three-dot menu or context menu in DeepSeek Harness (DSH) to open the same session in another browser tab, without copying or forking it.

- Package: `@zerger/dsh-session-new-tab`
- Version: `1.0.0`
- License: MIT, Copyright (c) 2026 zerger324
- Platform: Web only. Desktop and Android are not supported.

## Usage

1. Install and enable the plugin through DSH’s plugin manager.
2. Wait for the session list to finish loading.
3. Select “Open in new tab” from the target session row’s three-dot menu or context menu, not the workspace group menu.
4. If the browser blocks the tab, allow pop-ups for your DSH site and try again.

## Installation

After publication, install the exact version through DSH’s plugin manager:

```text
@zerger/dsh-session-new-tab@1.0.0
```

Before publication, run `npm run package` to build from source, then install the resulting `.tgz` through DSH’s local-package installation entry. No build scripts need to run during installation. Do not manually edit a generated Profile.

## Compatibility

- The original plugin passed 19/19 tests during the upgrade to DSH `0.3.0-rc.2`. Official service peer dependencies are `^0.3.0-rc.1`.
- Build scripts require Node.js `>=24.9.0`. When running DSH, follow DSH’s own Node.js requirements.
- Building, checking, testing and packaging require no dependency installation. DSH supplies the runtime services and native icon.
- The plugin adds no separate backend service, custom CSS or telemetry.

## Behavior and limitations

- The target is the session in the selected menu row, not the currently active session. It must exist, be ready and not be archived; it is checked again when clicked.
- The plugin does not create or fork sessions, send messages, copy drafts, unarchive sessions or change permissions.
- The plugin does not switch the original tab’s session or move its draft. However, same-origin tabs share DSH’s native last-selection record, so independent selection in each tab after refresh is not guaranteed.
- The new tab waits up to 10 seconds. Invalid, archived or unavailable targets produce a notice; the plugin does not open another session or create one instead.
- Target URL parameters are cleared after completion or termination. Client hot reload does not extend the deadline or reopen a processed target.
- Valid site authentication, browser permission for pop-ups and available native DSH services are prerequisites.

## Development

Run from the repository root; no `npm install` is needed:

```sh
npm run build
npm run check
npm test
npm run package
```

To specify an output directory, use an existing directory that is not a symbolic link:

```sh
npm run package -- --pack-destination /absolute/existing/directory
```

- `build`: use Node.js built-ins to generate the no-op Host entry and client bundle.
- `check`: check syntax, whether build outputs match the source, locales and publication metadata.
- `test`: build, then run client behavior tests and tests of the actual npm package’s file boundary and determinism.
- `package`: build and run `npm pack --ignore-scripts`, check the package file list, and retain a full-SHA-256-named archive in `.artifacts/` without deleting or overwriting existing archives.

The GitHub source contains `src/`, `scripts/`, `tests/`, locale files and project documentation. The npm package contains only `package.json`, both READMEs, `LICENSE`, `cordis.patch.yml`, the two `lib/` entries and the two locale JSON files. Build outputs, caches, temporary archives, credentials and local configuration are not uploaded to GitHub.

CI runs build, checks, tests and packaging on pushes and pull requests, and uploads the package artifact. It does not automatically publish to npm or create a Release.

## Reporting issues

After the repository is public, report problems in [Issues](https://github.com/zerger324/dsh-session-new-tab/issues), including your DSH version, browser version and reproduction steps. Do not attach credentials, session contents or private URLs. This plugin is maintained by an individual; response times and compatibility with future versions are not guaranteed.

## License

MIT. See [LICENSE](LICENSE).
