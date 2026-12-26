# Changelog

All notable changes to this project will be documented in this file.

## [v0.2.1] - 2026-12-26

### Coexistence with WebKit Autoloader and upstream sync
* **Fixed cache conflict**: The launcher now serves on `http://127.0.0.1:18182` (deeplink updated to match) instead of sharing port `18181` with upstream [ps5-webkit-autoloader](https://github.com/itsPLK/ps5-webkit-autoloader). AppCache is keyed by origin, so the two homescreen apps now keep separate caches and launching WebKit Autoloader no longer boots Linux.
* **Synced with upstream WebKit Autoloader v0.9.1**: Confirmed the bundled modular Wobkot Relapse runtime and submodule pins (remote-loader v0.3.2, elfldr v0.28, unified-autoloader v0.1.8) match upstream, and ported upstream's `submodules: recursive` CI checkout fix so nested Wobkot assets are built in releases.
* Added an offline-flow check that pins the origin/title-ID separation.

## [v0.2.0] - 2026-12-11

### Fully offline Wobkot chain
* **Offline exploit chain**: The launcher now bundles **Wobkot Relapse** and runs it entirely from the cached page. No local IP, network connection, or active network interface is required.
* **Firmware range**: Support is now **3.00–13.60**, including **12.60** and 9.05, using the modular [ps5-webkit-remote-loader](https://github.com/itsPLK/ps5-webkit-remote-loader) runtime.
* **Single autoloader flow**: Replaced the per-chain (Poops/Relapse) pages, the installer exploit chooser, and the `localStorage` routing with one modular page and one `payloads/autoloader.js` orchestrator.
* **Existing elfldr hand-off**: If an ELF loader is already listening on `127.0.0.1:9021`, the launcher sends the Linux loader directly instead of running the exploit again.
* **Firmware-matched loader**: 12.xx firmwares use `ps5-linux-loader-12xx.elf`; all others use `ps5-linux-loader.elf`.
* Updated dependencies: [ps5-elfldr](https://github.com/itsPLK/ps5-elfldr) v0.28, [ps5-unified-autoloader](https://github.com/itsPLK/ps5-unified-autoloader) v0.1.8, [ps5-webkit-remote-loader](https://github.com/itsPLK/ps5-webkit-remote-loader) v0.3.2 with Wobkot.
* **Removed**: Poops support and the network-dependent Relapse path.

## [v0.6.2] - 2026-10-28

- Updated [ps5-unified-autoloader](https://github.com/itsPLK/ps5-unified-autoloader) to v0.1.6
  - includes bundled [Payload Manager](https://github.com/itsPLK/ps5-payload-manager) v0.6.3
- Updated [ps5-elfldr](https://github.com/itsPLK/ps5-elfldr) to v0.27
- Updated [ps5-webkit-remote-loader](https://github.com/itsPLK/ps5-webkit-remote-loader) to v0.1.2
  - Added Relapse support for FW 11.40 (credit: [@tidewell](https://github.com/tidewell), [@notmaj0r](https://github.com/notmaj0r))
## [v0.6.1] - 2026-10-08

* **9.05, 11.40 & 11.60**: Added missing offsets to fix Poops support.
  *(Note: Relapse remains unsupported on 9.05 and 11.40)*

## [v0.6.0] - 2026-10-07

### Unified Architecture & Upstream Remote Loader Base
* **Single Shared Base**: WebKit Autoloader is now built on top of [ps5-webkit-remote-loader](https://github.com/itsPLK/ps5-webkit-remote-loader), unifying the userland exploit runner, ROP primitives, and payload pipeline across both Poops and Relapse.
* **Developer Iteration & Contributions**: Developers looking to experiment with, test, or improve Poops or Relapse can now do so easily in [ps5-webkit-remote-loader](https://github.com/itsPLK/ps5-webkit-remote-loader) by loading payloads over the network (port 9027). Any improvements made in that repo can be contributed upstream to directly benefit both projects.

### Dropped umtx2 (FW <= 5.50)
* **Dropped Legacy umtx2 Support**: Support for firmwares 1.00–5.50 via umtx2 has been dropped in this release. That path was not receiving updates and was blocking development and architectural changes.
* **Future Lower Firmware Support**: Support for lower firmwares may be added back in the future if it is added to [ps5-webkit-remote-loader](https://github.com/itsPLK/ps5-webkit-remote-loader). Contributions to bring lower firmware support to the new unified base are welcome!

### Exploit & Stability Improvements
* **Relapse Stability**: Stability and reliability improvements for the Relapse chain.

---
For changelogs of previous releases, see [GitHub Releases](https://github.com/itsPLK/ps5-webkit-autoloader/releases).

