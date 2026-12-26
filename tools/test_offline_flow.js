// The installer is now a single offline app: no Poops/Relapse chooser, no
// localStorage routing, and no per-chain pages. These checks pin that shape so
// stale selection code cannot creep back in.
const assert = require('node:assert/strict');
const fs = require('node:fs');

const installer = fs.readFileSync('frontend/installer-page/index.html', 'utf8');
const pointer = fs.readFileSync('frontend/pointer/index.html', 'utf8');
const app = fs.readFileSync('frontend/autoloader/index.html', 'utf8');
const httpServer = fs.readFileSync('src/http_server.c', 'utf8');
const makefile = fs.readFileSync('Makefile', 'utf8');

// 1. The installer caches immediately. No choice may gate the manifest.
assert(installer.includes('manifest="/cache.appcache"'), 'installer must carry the AppCache manifest');
for (const gone of ['wkal_exploit', 'wkal_pending', '?exploit', "get('exploit')",
  'id="poops"', 'id="relapse"', 'Select Exploit', 'Poops', 'Relapse network']) {
  assert(!installer.includes(gone), 'installer still references ' + gone);
}
assert(installer.includes('3.00–13.60'), 'installer must name the supported firmware range');

// 2. The pointer is a pure cache-marker check, then the single app page.
assert(pointer.includes("base + 'index.html'"), 'pointer must navigate to the app index');
for (const gone of ['wkal_exploit', 'wkal_pending', 'poops.html', 'relapse.html',
  'localStorage']) {
  assert(!pointer.includes(gone), 'pointer still references ' + gone);
}

// 3. The modular page runs exactly one orchestrator payload.
assert(app.includes('name: "autoloader.js"'), 'app must run the orchestrator');
assert(app.includes('url: "payloads/autoloader.js"'), 'app must load the orchestrator');
assert(app.includes('args: [[PAYLOAD_ELF_ARGS]]'), 'app must carry loader resource args');
assert(!app.includes('poops.js') && !app.includes('relapse.js'),
  'app must not name an exploit directly; the orchestrator dispatches');
assert(app.includes('src/wobkot_bootstrap.js') && app.includes('src/site.js'),
  'app must load the Wobkot modular runtime');

// 4. The server only gates unsupported firmware; it holds no chain selection.
for (const gone of ['supported_chains', '?exploit', '"exploit"', 'int poops =',
  'int requested']) {
  assert(!httpServer.includes(gone), 'http_server.c still references ' + gone);
}
assert(httpServer.includes('static int firmware_supported(struct MHD_Connection *conn) {'));
assert(httpServer.includes('fw >= 3.00f && fw <= 13.60f'));
assert(httpServer.includes('if (entry_page && !cache_allowed) {'));

// 5. The build stages the modular directory, not per-chain HTML files.
assert(makefile.includes('tools/build_modular_page.py'), 'Makefile must use the modular builder');
assert(makefile.includes('cp -R build/autoloader/. $(STAGE)/app/$(BUILD_VERSION)/'),
  'Makefile must stage the whole modular page');
assert(!makefile.includes('for chain in $(CHAINS)'), 'Makefile must not loop over chains');
assert(!makefile.includes('poops.js') && !makefile.includes('relapse.js'),
  'Makefile must not name an exploit directly');

// 6. The manifest generator caches the app, not chain pages.
const registry = fs.readFileSync('tools/gen_file_registry.py', 'utf8');
assert(!registry.includes('selected_exploit'), 'registry must not reference a selected exploit');
assert(registry.includes('__complete__'), 'registry must create the completeness marker');

// 7. Isolate the browser origin from upstream WebKit Autoloader (port 18181).
// AppCache is keyed by origin (scheme + host + port); sharing a port makes the
// two installed titles load each other's cached /app/index.html.
const wkali = fs.readFileSync('include/wkali.h', 'utf8');
const param = fs.readFileSync('assets/param.json.template', 'utf8');
const main = fs.readFileSync('src/main.c', 'utf8');
const port = /#define\s+WKALI_PORT\s+(\d+)/.exec(wkali);
assert(port, 'wkali.h must define WKALI_PORT');
assert.notEqual(port[1], '18181', 'port must not collide with WebKit Autoloader');
assert(param.includes('"deeplinkUri": "http://127.0.0.1:' + port[1] + '/app/index.html"'),
  'deeplink must use WKALI_PORT');
assert(main.includes('WKALI_PORT'), 'installer must serve on WKALI_PORT');
assert(httpServer.includes('http://127.0.0.1:' + port[1]), 'server comment must match WKALI_PORT');
assert(wkali.includes('WKAL_TITLE_ID "WKAL00002"'), 'title ID must differ from WKAL00001');

console.log('Offline flow passed: one cached app, isolated origin, firmware-gated installer, no chain selection.');
