// Exercise cache completion, failures, repair and the pointer without a PS5.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function setup(file, options = {}) {
  const html = fs.readFileSync(file, 'utf8');
  const code = html.match(/<script>([\s\S]*?)<\/script>/)[1]
    .replaceAll('[[VERSION_PLACEHOLDER]]', 'test-version')
    .replaceAll('[[APP_DIR_PLACEHOLDER]]', 'test-version')
    .replaceAll('[[BUILD_TIME_PLACEHOLDER]]', 'test-build');
  const nodes = Object.fromEntries(['status', 'repair', 'progress', 'percent', 'detail',
    'progressBar', 'logContainer', 'cacheCorruptOverlay', 'cancelRepair', 'repairMessage']
    .map(key => [key, { hidden: true, className: '', textContent: '', style: {}, focus() {},
      setAttribute(key, value) { this[key] = String(value); },
      removeAttribute(key) { delete this[key]; } }]));
  nodes.status.textContent = 'Caching content...';
  nodes.progress['aria-valuenow'] = '0';
  const requests = [];
  const logRequests = [];
  const listeners = {};
  let swaps = 0;
  let target;
  const sandbox = {
    URLSearchParams,
    XMLHttpRequest: function () {
      this.open = (method, path) => { this.path = path; };
      this.send = () => { logRequests.push(this); };
      this.abort = () => { this.aborted = true; };
      this.getResponseHeader = () => '42';
    },
    document: { getElementById: key => nodes[key] },
    navigator: { userAgent: options.fw ? 'PlayStation 5/' + options.fw : 'Mozilla/5.0' },
    location: { search: '', pathname: '/', replace: path => { target = path; } },
    confirm: () => !!options.confirm,
    setTimeout: () => {},
    fetch: async path => {
      requests.push(path);
      if (path.endsWith('__complete__'))
        return { text: async () => options.incomplete ? 'wrong' : 'test-version' };
      return { ok: !options.requestFails };
    },
    applicationCache: options.noCache ? undefined : {
      UNCACHED: 0, CHECKING: 1, DOWNLOADING: 2, OBSOLETE: 3, UPDATEREADY: 4, CACHED: 5,
      status: options.status === undefined ? 4 : options.status,
      addEventListener: (event, fn) => { listeners[event] = fn; },
      swapCache() {
        if (this.status !== this.UPDATEREADY) {
          const error = new Error('The object is in an invalid state');
          error.name = 'InvalidStateError';
          throw error;
        }
        swaps++;
        this.status = this.CACHED;
      },
    },
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  return { nodes, requests, logRequests, listeners, swaps: () => swaps, target: () => target };
}

const flush = () => new Promise(resolve => setImmediate(resolve));

(async () => {
  // The cache alone is enough to install; there is no exploit choice anymore.
  for (const event of ['cached', 'noupdate', 'updateready']) {
    for (const status of [4, 5]) {
      const test = setup('frontend/installer-page/index.html', { fw: '12.60', status });
      test.listeners[event]();
      test.listeners[event]();
      await flush();
      assert.deepEqual(test.requests, ['/app/test-version/__complete__', '/install'],
        event + ' at status ' + status + ': should install');
      assert.equal(test.swaps(), event === 'updateready' && status === 4 ? 1 : 0,
        event + ' at status ' + status + ': unexpected number of swaps');
      assert.match(test.nodes.status.textContent, /Installed/);
      assert.equal(test.nodes.status.className, 'success');
      assert.equal(test.nodes.progress.className, 'success');
      assert.equal(test.logRequests[0].aborted, true, 'stop polling when the server shuts down');
      test.listeners.cached();
      assert.equal(test.nodes.progress.className, 'success', 'late cache events must preserve success');
    }
  }

  // The offline Wobkot chain covers 3.00-13.60, including 9.05 and 12.60.
  for (const fw of ['3.00', '7.00', '9.05', '11.40', '12.60', '13.60']) {
    const page = setup('frontend/installer-page/index.html', { fw });
    assert.notEqual(page.nodes.status.textContent, 'Unsupported firmware ' + fw);
    assert(Object.keys(page.listeners).length > 0, fw + ': caching must start');
    assert.equal(page.logRequests[0].path, '/logs?pos=0');
  }

  // Unsupported firmware refuses outright and signals /exit to the server.
  for (const fw of ['2.50', '13.61', '14.00']) {
    const dead = setup('frontend/installer-page/index.html', { fw });
    assert.match(dead.nodes.status.textContent, new RegExp('Unsupported firmware ' + fw.replace('.', '\\.')));
    assert.match(dead.nodes.detail.textContent, /3\.00–13\.60/);
    assert(dead.requests.includes('/exit'),
      'unsupported firmware must request /exit to stop the installer daemon');
    assert.equal(Object.keys(dead.listeners).length, 0, 'nothing may cache on unsupported firmware');
  }

  // Progress is reported, and never claims 100% before the cache is complete.
  const meter = setup('frontend/installer-page/index.html', { fw: '11.00' });
  meter.listeners.progress({ loaded: 1, total: 4 });
  assert.equal(meter.nodes.progress['aria-valuenow'], '25');
  assert.equal(meter.nodes.progressBar.style.transform, 'scaleX(0.25)');
  assert.equal(meter.nodes.percent.textContent, '25%');
  meter.listeners.progress({ loaded: 4, total: 4 });
  assert.equal(meter.nodes.progress['aria-valuenow'], '99', '100% requires completed cache');
  meter.listeners.progress({ loaded: 1, total: 0 });
  assert.equal(meter.nodes.progress['aria-valuenow'], undefined);
  assert.equal(meter.nodes.progress.className, 'indeterminate');
  meter.listeners.cached();
  await flush();
  assert.equal(meter.nodes.progress['aria-valuenow'], '100');
  assert.equal(meter.nodes.progressBar.style.transform, 'scaleX(1)');
  assert.equal(meter.nodes.progress.className, 'success');
  assert.equal(meter.nodes.percent.textContent, '100%');

  // Log polling appends native installer output.
  const logs = setup('frontend/installer-page/index.html', { fw: '11.00' });
  logs.logRequests[0].status = 200;
  logs.logRequests[0].responseText = '[PS5LL] Caching content\n';
  logs.logRequests[0].onload();
  assert.equal(logs.nodes.logContainer.hidden, false);
  assert.match(logs.nodes.logContainer.textContent, /Caching content/);

  // A download that finishes but whose marker does not match is a real failure.
  for (const options of [{ incomplete: true }, { requestFails: true }]) {
    const test = setup('frontend/installer-page/index.html', { fw: '11.00', ...options });
    test.listeners.downloading();
    test.listeners.cached();
    await flush();
    assert.equal(test.nodes.repair.hidden, false, 'a bad marker must offer repair');
    if (options.incomplete) assert(!test.requests.includes('/install'));
  }

  // An error during a download is corruption; one during the check is not, and
  // neither may be silent.
  const during = setup('frontend/installer-page/index.html', { fw: '11.00' });
  during.listeners.downloading();
  during.listeners.error();
  assert.equal(during.nodes.repair.hidden, false, 'a download failure must offer repair');
  assert.equal(during.nodes.cacheCorruptOverlay.hidden, false);
  assert.equal(during.nodes.status.className, 'error');
  assert.equal(during.logRequests[0].aborted, true, 'stop polling after a cache failure');
  during.nodes.cancelRepair.onclick();
  assert.equal(during.nodes.cacheCorruptOverlay.hidden, true);
  assert.deepEqual(during.requests, [], 'dismissing repair must not clear browser data');

  for (const event of ['error', 'obsolete']) {
    for (const phase of ['before', 'after']) {
      const quiet = setup('frontend/installer-page/index.html', { fw: '11.00' });
      if (phase === 'after') {
        quiet.listeners.downloading();
        quiet.listeners.cached();
        await flush();
        assert.match(quiet.nodes.status.textContent, /Installed/);
      }
      quiet.listeners[event]();
      await flush();
      assert.equal(quiet.nodes.repair.hidden, true,
        event + ' ' + phase + ' download must not offer WebKit-data repair');
      assert.equal(quiet.nodes.cacheCorruptOverlay.hidden, true);
      const expected = phase === 'after' ? /Installed/
        : event === 'obsolete' ? /superseded/
        : /could not be checked/;
      assert.match(quiet.nodes.status.textContent, expected,
        event + ' ' + phase + ' left the status as: ' + quiet.nodes.status.textContent);
    }
  }

  // Repair is offered but does nothing until confirmed.
  const silent = setup('frontend/installer-page/index.html', { fw: '11.00' });
  silent.listeners.error();
  silent.nodes.repair.onclick();
  await flush();
  assert.equal(silent.requests.length, 0, 'Repair requires confirmation');

  const repair = setup('frontend/installer-page/index.html', { fw: '11.00', confirm: true });
  repair.listeners.downloading();
  repair.listeners.error();
  repair.nodes.repair.onclick();
  await flush();
  assert.deepEqual(repair.requests, ['/clear-webkit-data']);
  assert.match(repair.nodes.status.textContent, /cleared/);

  // Without AppCache there is nothing to do and nothing is requested.
  const absent = setup('frontend/installer-page/index.html', { fw: '11.00', noCache: true });
  assert.equal(absent.requests.length, 0);
  assert.match(absent.nodes.status.textContent, /does not support/);

  // The pointer redirects only on a complete cache.
  for (const incomplete of [false, true]) {
    const pointer = setup('frontend/pointer/index.html', { incomplete });
    await flush();
    assert.equal(pointer.target(), incomplete ? undefined : '/app/test-version/index.html');
    if (incomplete) assert.match(pointer.nodes.status.textContent, /incomplete/);
  }

  console.log('Installer checks passed: cache events, marker, firmware gate, errors, repair and pointer.');
})().catch(error => { console.error(error); process.exitCode = 1; });
