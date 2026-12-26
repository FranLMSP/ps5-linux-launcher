> **Disclaimer:** This is a personal fork made for my own use. I do not intend to actively maintain or provide support for this project. Use at your own risk.

<p align="center">
 <img src="./logo.webp" width="128" />
</p>
<h1 align="center">PS5 Linux Launcher</h1>
&nbsp;
<p align="center">One-click launcher to boot Linux on your PS5.<br>Supports firmwares <b>3.00&ndash;13.60</b> (tested primarily on <b>12.60</b>) with a fully offline WebKit chain.</p>

## What this does

PS5 Linux Launcher is a fork/customization of [ps5-webkit-autoloader](https://github.com/itsPLK/ps5-webkit-autoloader). When launched from the PS5 homescreen:

1. It runs the bundled **Wobkot Relapse** WebKit/kernel exploit entirely from the cached page.
2. Instead of letting you choose arbitrary payloads, it automatically loads the firmware-matched `ps5-linux-loader.elf` (from this fork) to boot Linux.
3. Everything is served offline from the console after a one-time install. **No network connection or active network interface is required** — the exploit and all assets come from the local cache.

> Note: the launcher carries both loader builds. Any build made while both `ps5-linux-loader.elf` and `ps5-linux-loader.12xx.elf` are present embeds both and chooses at runtime from the console firmware: 12.xx uses the 12.xx loader, everything else uses the all-11/13 loader. For another firmware, rebuild after placing a matching `ps5-linux-loader.elf` in the repo root.

If an ELF loader is already listening on port 9021 (the console is already jailbroken), the launcher skips the exploit and streams the Linux loader straight to it.

## Setup Instructions

There are two ways to install the launcher. You can install the launcher itself as a payload (e.g. via Payload Manager) or host/setup via PC.

### Option 1: Install via Payload Manager (recommended, fully offline)
This is convenient if you already run Payload Manager or want to install directly from a payload environment. It needs no network connection on the console.

1. Download the latest release artifacts from this repo (or build them). You need:
   - `ps5-linux-launcher-installer_vX.Y.Z.elf` (installer payload)
   - or use the host script if doing PC-hosted setup
2. Send `ps5-linux-launcher-installer.elf` to your PS5 using Payload Manager / elfldr / your preferred payload sender.
3. The installer will open the browser to cache the launcher page, create the **PS5 Linux Launcher** app on the homescreen, and exit.
4. Reboot once, then launch **PS5 Linux Launcher** from the homescreen.

### Option 2: PC-hosted setup (if not jailbroken yet)
If you aren't jailbroken yet, host the setup page locally on your PC:

1. Download `ps5-linux-launcher-host.py` (or `.exe`) from the Releases page and run it on a PC on the same network.
2. On your PS5, point the User's Guide / browser at the address the host prints (or set your network's DNS server to your PC's IP address).
3. Open the **User's Guide** from Settings to run the installer, which will add **PS5 Linux Launcher** to your homescreen.
4. Reboot once, then launch **PS5 Linux Launcher** from the homescreen.

## How to Use

1. Make sure you have your Linux USB drive prepared (see [ps5-linux](https://github.com/ps5-linux/ps5-linux) installation docs).
2. Launch **PS5 Linux Launcher** from the PS5 homescreen.
3. The launcher runs the offline Wobkot Relapse chain for your firmware and automatically sends the matching `ps5-linux-loader.elf` to boot Linux.
4. Follow the normal Linux boot sequence (rest mode/power button as described in ps5-linux docs).

## Coexisting with WebKit Autoloader

This launcher and upstream [ps5-webkit-autoloader](https://github.com/itsPLK/ps5-webkit-autoloader) can be installed side by side. Since v0.2.1 this launcher uses its own browser origin (`http://127.0.0.1:18182`, title ID `WKAL00002`) while WebKit Autoloader stays on `http://127.0.0.1:18181` (`WKAL00001`). Browser AppCache is per-origin, so the two apps no longer overwrite each other's cached `/app/index.html` and launching WebKit Autoloader no longer boots Linux.

If you previously installed v0.2.0 (which shared port 18181), re-run the WebKit Autoloader installer once to restore its own cache on 18181; otherwise its old cache entry still points at the Linux page until WebKit data is cleared.

## Building from source

Requirements:
- PS5 Payload SDK installed at `/opt/ps5-payload-sdk` (or set `SDK` in Makefile)
- Docker (for the full release build script)
- Python 3, Node.js (for tests/tools)

Build artifacts:
```bash
# Build installer ELF
make clean && make all

# Build PC host script
make host

# Or build full release bundle
./build_release.sh
```

The launcher embeds `ps5-linux-loader.elf` from `./ps5-linux-loader.elf`. If `ps5-linux-loader.12xx.elf` is present as well, the same build embeds both and the orchestrator chooses one from `api.fw` at runtime; remove it (or override `AUTOLOAD_PAYLOAD_12XX`) for a single-loader build. The page itself is assembled by `tools/build_modular_page.py`, which stages the Wobkot runtime, `payloads/relapse.js`, `payloads/autoloader.js`, `payloads/autoload.js`, elfldr and the loader ELF(s) into one offline app.

## Credits

- Based on [ps5-webkit-autoloader](https://github.com/itsPLK/ps5-webkit-autoloader) by PLK
- [ps5-webkit-remote-loader](https://github.com/itsPLK/ps5-webkit-remote-loader) and its vendored [Wobkot](https://github.com/wobkot/ps5-wobkot) Relapse implementation
- [PS5-LiteJB](https://github.com/Edigax/PS5-LiteJB) for the offline packaging reference
- [ps5-linux-loader](https://github.com/ps5-linux/ps5-linux-loader) by ps5-linux team (TheOfficialFloW, etc.)
- [ps5-payload-sdk](https://github.com/ps5-payload-dev/sdk) and [elfldr](https://github.com/ps5-payload-dev/elfldr) by john-tornblom

## License

GPL-3.0
