# PS5 Linux Launcher architecture

This repository installs an offline homescreen app whose page runs a complete
WebKit/kernel chain and then boots Linux. It is a fork of
[ps5-webkit-autoloader](https://github.com/itsPLK/ps5-webkit-autoloader) and
builds on `third_party/ps5-webkit-remote-loader`, which owns the WebKit userland,
the Wobkot runtime, firmware handling, the ROP worker, the standalone runtime and
the shared native installer helpers. This repository supplies the Linux-loader
payload, the installer branding and the release packaging.

The installer and runtime are fully offline. After the one-time cache install the
console needs no local IP, network connection or active network interface.

## Runtime

`tools/build_modular_page.py` assembles one page directory. It stages:

- `src/` and `offsets/` from remote-loader,
- `vendor/wobkot/` (userland, kernel, and the PS5 Relapse implementation),
- `shared/` (shellcode, `kexp`, and elfldr),
- `payloads/relapse.js` (Wobkot invocation boundary),
- `payloads/autoloader.js` (this repository's orchestrator),
- `payloads/autoload.js` (this repository's ELF hand-off),
- `ps5-linux-loader.elf` and, when present, `ps5-linux-loader-12xx.elf`.

The generated page runs exactly one top-level payload:

```js
{ name: "autoloader.js", url: "payloads/autoloader.js",
  args: ["ps5-linux-loader.elf", "ps5-linux-loader-12xx.elf"] }
```

The orchestrator (`payloads/autoloader.js`) then:

1. Probes `127.0.0.1:9021`. If elfldr accepts the connection the console is
   already jailbroken: it fetches `autoload.js` and the firmware-matched loader,
   hands the loader to that elfldr, requests `api.stopQueue()`, and stops. The
   kernel exploit is not run again.
2. Otherwise checks whether the process is already uid 0. If it is, but no
   elfldr is listening, it stops with an explanation rather than running the
   exploit twice.
3. Pre-fetches `payloads/relapse.js`, `payloads/autoload.js` and the loader
   bytes **before** any kernel exploit runs, because fetches after the jailbreak
   are not guaranteed to survive.
4. Runs `payloads/relapse.js`, which calls Wobkot's Relapse implementation and
   brings up elfldr on port 9021.
5. Runs `autoload.js` with the prefetched bytes: it maps the ELF, streams it to
   elfldr, then unmaps and closes the socket.

The 12.xx loader has the 12.xx offset tables; the all-11/13 loader deliberately
does not. The orchestrator chooses `ps5-linux-loader-12xx.elf` when `api.fw`
starts with `12.`, and `ps5-linux-loader.elf` otherwise, falling back to the
other resource if one is missing.

Wobkot's Relapse covers PS5 firmware **3.00–13.60**, online or offline. The
remote-loader adapter rejects firmware outside that range before running WebKit.

## Installation flow

There is no exploit chooser. The installer page carries
`manifest="/cache.appcache"` unconditionally and starts caching as soon as the
browser loads it.

1. The HTTP server decides per request, from the `User-Agent` (or a `?fw=`
   argument used for desktop preview), whether the firmware is supported
   (3.00–13.60). Unsupported firmware is served the entry page **without** the
   manifest attribute, so the page displays a message and requests `/exit`
   without starting a cache.
2. The browser caches the single modular app, including both loader ELFs.
3. On `cached`, `noupdate` or `updateready`, the page verifies the versioned
   `__complete__` marker and calls `/install`.
4. Only after `/install` succeeds does the native installer create the
   homescreen shortcut and stop the server.

The stable `/app/index.html` pointer also verifies `__complete__` before
redirecting to `/app/<version>/index.html`. A partial cache can never launch the
app.

The cache layout is:

```text
/index.html                                  installer/cache entry
/logo.svg                                    installer logo asset
/cache.appcache                              generated manifest
/app/index.html                              stable homescreen pointer
/app/<version>/index.html                    modular autoloader app
/app/<version>/src/...                       remote-loader runtime
/app/<version>/vendor/wobkot/...             Wobkot runtime
/app/<version>/offsets/...                   firmware offset tables
/app/<version>/payloads/autoloader.js        orchestrator
/app/<version>/payloads/relapse.js           Wobkot Relapse boundary
/app/<version>/payloads/autoload.js          ELF hand-off
/app/<version>/ps5-linux-loader.elf          all-11/13 loader
/app/<version>/ps5-linux-loader-12xx.elf     12.xx loader (when present)
/app/<version>/shared/...                    elfldr, kexp, shellcode
/app/<version>/__complete__                  version marker, last in CACHE
```

The HTTP server's only firmware logic is inclusion of the manifest attribute on
`/index.html`; it stores no chain selection in memory or on disk.

### Origin isolation from WebKit Autoloader

HTML5 AppCache (and localStorage/cookies) is keyed by origin — scheme, host and
**port**. The launcher serves and installs on `http://127.0.0.1:18182` with title
ID `WKAL00002` and thread name `ps5ll.elf`, whereas upstream
[ps5-webkit-autoloader](https://github.com/itsPLK/ps5-webkit-autoloader) uses
port `18181`, `WKAL00001` and `wkali.elf`. Even though both use the same
`/app/index.html` deeplink and `/cache.appcache` manifest path, their distinct
origins keep the two caches completely separate, so launching WebKit Autoloader
can never load the Linux app from AppCache (and vice versa). `WKALI_PORT` and the
deeplink in `assets/param.json.template` must be kept in sync.

## Build

- `make page`: verify/download dependencies, then call
  `tools/build_modular_page.py` to stage `build/autoloader/`.
- `make all`: stage the installer page, stable pointer and modular app into
  `frontend/dist/`; generate a compressed C registry and AppCache manifest;
  compile the installer ELF with the PS5 SDK. Docker provides the SDK and
  libmicrohttpd from remote-loader's Docker recipe.
- `make host HOST_PAYLOAD=<installer.elf>`: build the modular page embedding the
  installer ELF, then package it with remote-loader's `tools/build_host.py` into
  `ps5-linux-launcher-host.py` for PC-hosted setup.
- `make dev`: serve the generated modular page on localhost:8123.
- `make clean`: remove generated pages, registry and unversioned artifacts;
  retain verified downloads in `build/deps/` for offline rebuilds.

`tools/download_deps.sh` downloads the pinned itsPLK elfldr and
unified-autoloader release assets, caching verified digest sidecars. The Wobkot
runtime and remote-loader sources come from the submodules; run
`git submodule update --init --recursive` so `vendor/wobkot` is populated.

`build_release.sh` pins `BUILD_VERSION` once across Docker, page/cache
generation, and host packaging, then writes versioned ELF/Python artifacts.
GitHub Actions also packages the Python host as a Windows executable.

## Verification

`make test-native` runs remote-loader's common native helper tests on Linux (or
inside the SDK container). PS5 services are stubbed and all `/user` filesystem
operations are redirected into a temporary tree. The tests cover installation
and updates, embedded resources, service errors, notifications, browser launch,
foreground-user cleanup, long-log truncation and raw DEFLATE.

`make test` runs the offline suites:

- `tools/test_modular_build.py` verifies the staged Wobkot runtime, both Linux
  loader binaries, and the generated payload args.
- `tools/test_autoloader_payload.js` drives the orchestrator: direct hand-off to
  an existing elfldr, Relapse+autoload, 11.xx/12.xx/13.xx loader selection, the
  12.xx-to-default fallback, and safe stops on probe/exploit/hand-off failures.
- `tools/test_autoload_payload.js` covers ELF staging, prefetched bytes, short
  socket writes, cleanup, and the same firmware-aware loader selection.
- `tools/test_installer.js` checks cache events, the marker gate, the firmware
  gate, error handling, repair confirmation and the pointer.
- `tools/test_offline_flow.js` pins the single-app shape: no chooser, no
  `localStorage` routing, no per-chain pages.

None of this can establish exploit reliability; that needs a PS5 hardware run.
`SIMULATE=1|2` and `tools/build_cache_corruption_test_elfs.sh` remain available
for hardware testing of failed-cache repair.
