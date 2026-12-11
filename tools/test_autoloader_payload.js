// Offline checks for the launcher orchestrator: probe 9021, hand the selected
// loader to an existing elfldr, or run Wobkot Relapse then autoload.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('payloads/autoloader.js', 'utf8');

function pointer(low) {
  return { low, hi: 0, add32(n) { return pointer(this.low + n); } };
}

function makeElf(size = 0x1007) {
  const bytes = new Uint8Array(size);
  bytes.set([0x7f, 0x45, 0x4c, 0x46]);
  for (let i = 4; i < bytes.length; i++) bytes[i] = i & 255;
  return bytes;
}

async function run(options = {}) {
  const fw = options.fw || '11.00';
  const args = options.args || [];
  const memory = new Map();
  const fetches = [];
  const executes = [];
  const stops = [];
  const logs = [];
  let closed = 0;
  let next = 0x20000000;
  const elf = makeElf();
  const files = {
    'payloads/relapse.js': 'RELAPSE_CODE',
    'payloads/autoload.js': 'AUTOLOAD_CODE',
  };
  if (options.names) {
    for (const name of Object.keys(options.names)) files[name] = options.names[name];
  }

  const api = {
    args,
    fw,
    log: async (message) => { logs.push(message); },
    stopQueue(reason) { stops.push(reason); return true; },
    p: {
      malloc(size) { const p = pointer(next); next += size; return p; },
      write1(p, value) { memory.set(p.low, value & 255); },
    },
    chain: { async syscall(n, a, b) {
      if (n === 0x61) {
        if (options.socketFails) return pointer(-1);
        return pointer(12);
      }
      if (n === 0x62) {
        assert.deepEqual(Array.from({ length: 8 }, (_, i) => memory.get(b.low + i)),
          [16, 2, 0x23, 0x3d, 127, 0, 0, 1]);
        if (options.connectThrows) throw new Error('connect failed unexpectedly');
        return pointer(options.listening ? 0 : -1);
      }
      if (n === 6) { closed++; return pointer(0); }
      if (n === 24) return pointer(options.root ? 0 : 1000);
      throw new Error('Unexpected syscall ' + n);
    } },
    async executePayload(code, payloadArgs = []) {
      executes.push({ code, args: payloadArgs });
      if (options.exploitFails && code === 'RELAPSE_CODE') return { failed: true };
      if (options.handoffFails && code === 'AUTOLOAD_CODE') return { failed: true };
      if (options.executeThrows) throw new Error('payload execution failed unexpectedly');
      return { failed: false };
    },
  };

  const sandbox = {
    api, console, DataView, Uint8Array, ArrayBuffer, String,
    fetch: async (path) => {
      fetches.push(path);
      if (options.fetchThrows) throw new Error('fetch failed unexpectedly');
      const body = files[path];
      const missing = options.missing || [];
      if (missing.includes(path) || (body === undefined && !path.endsWith('.elf')))
        return { ok: false, arrayBuffer: async () => new ArrayBuffer(0), text: async () => '' };
      if (path.endsWith('.js')) return { ok: true, text: async () => body };
      return { ok: true, arrayBuffer: async () => elf.buffer };
    },
  };
  vm.createContext(sandbox);
  let error;
  try { await vm.runInContext(`(async function () { ${source}\n})().then(fn => fn(api))`, sandbox); }
  catch (e) { error = e; }
  return { error, fetches, executes, stops, logs, elf, closed };
}

(async () => {
  // An existing loader gets the selected binary directly. Nothing else runs.
  for (const options of [
    { listening: true, fw: '11.00', args: ['ps5-linux-loader.elf'] },
    { listening: true, fw: '13.60', args: ['ps5-linux-loader.elf'] },
    { listening: true, fw: '12.60', args: ['all.elf', 'twelve.elf'] },
    { listening: true, fw: '11.40', args: ['all.elf', 'twelve.elf'] },
    { listening: true, fw: '12.60', args: ['only.elf'] },
  ]) {
    const result = await run(options);
    assert.ifError(result.error);
    assert.equal(result.executes.length, 1, JSON.stringify(options));
    assert.equal(result.executes[0].code, 'AUTOLOAD_CODE');
    const selected = options.args.length >= 2
      ? (options.fw.startsWith('12.') ? options.args[1] : options.args[0])
      : options.args[0];
    assert.equal(result.executes[0].args[0], selected, JSON.stringify(options));
    assert(result.executes[0].args[1] instanceof ArrayBuffer, 'prefetched ELF bytes are passed');
    assert.equal(result.stops.length, 1);
    assert.match(result.stops[0], /already-running ELF loader/);
    assert(!result.fetches.includes('payloads/relapse.js'), 'must not load Relapse');
    assert.equal(result.closed, 1);
  }

  // No loader: prefetch everything, run Relapse, then autoload the same ELF.
  const fresh = await run({ fw: '12.60', args: ['all.elf', 'twelve.elf'] });
  assert.ifError(fresh.error);
  assert.deepEqual(fresh.executes.map(call => call.code), ['RELAPSE_CODE', 'AUTOLOAD_CODE']);
  assert.equal(fresh.executes[0].args.length, 0);
  assert.equal(fresh.executes[1].args[0], 'twelve.elf');
  assert(fresh.executes[1].args[1] instanceof ArrayBuffer);
  assert.equal(fresh.stops.length, 0);
  assert.deepEqual(fresh.fetches, [
    'payloads/relapse.js', 'payloads/autoload.js', 'twelve.elf',
  ]);
  assert.equal(fresh.closed, 1);

  // The all-11/13 loader is chosen on non-12 firmware.
  const old = await run({ fw: '11.40', args: ['all.elf', 'twelve.elf'] });
  assert.ifError(old.error);
  assert.deepEqual(old.fetches, ['payloads/relapse.js', 'payloads/autoload.js', 'all.elf']);
  assert.equal(old.executes[1].args[0], 'all.elf');

  // Missing 12.xx resource falls back to the default loader.
  const fallback = await run({ fw: '12.60', args: ['all.elf', 'twelve.elf'],
    missing: ['twelve.elf'] });
  assert.ifError(fallback.error);
  assert.equal(fallback.executes[1].args[0], 'all.elf');
  assert.deepEqual(fallback.fetches, [
    'payloads/relapse.js', 'payloads/autoload.js', 'twelve.elf', 'all.elf',
  ]);

  // Already root but no elfldr: refuse instead of running Relapse twice.
  const root = await run({ root: true });
  assert(root.error);
  assert.match(root.error.message, /already jailbroken/);
  assert.equal(root.executes.length, 0);
  assert.deepEqual(root.fetches, []);

  // A failed probe stops the queue rather than blindly running the exploit.
  for (const options of [{ socketFails: true }, { connectThrows: true }]) {
    const result = await run(options);
    assert(result.error, JSON.stringify(options));
    assert.equal(result.stops.length, 1);
    assert.match(result.stops[0], /Could not check/);
    assert.equal(result.executes.length, 0);
  }

  // A failed exploit must not send an ELF.
  const exploitFailed = await run({ exploitFails: true });
  assert(exploitFailed.error);
  assert.equal(exploitFailed.executes.length, 1);
  assert.equal(exploitFailed.executes[0].code, 'RELAPSE_CODE');
  assert.equal(exploitFailed.stops.length, 0);

  // A failed hand-off stops the queue and never falls back to the exploit.
  for (const options of [{ listening: true, handoffFails: true },
    { listening: true, executeThrows: true },
    { listening: true, fetchThrows: true },
    { listening: true, missing: ['payloads/autoload.js'] }]) {
    const result = await run(options);
    assert(result.error, JSON.stringify(options));
    assert.equal(result.stops.length, 1, JSON.stringify(options));
    assert.match(result.stops[0], /Could not hand/);
    assert(!result.executes.some(call => call.code === 'RELAPSE_CODE'), JSON.stringify(options));
  }

  console.log('Orchestrator checks passed: direct hand-off, Relapse+autoload, loader selection, fallback and safe stops.');
})().catch(error => { console.error(error); process.exitCode = 1; });
