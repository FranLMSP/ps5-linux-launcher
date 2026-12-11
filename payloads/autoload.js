// Final payload. The launcher orchestrator runs Wobkot Relapse first, which
// brings up elfldr on port 9021, then calls this payload with the selected
// Linux loader already in memory; this stages it and hands it over.
//
// It can also be run directly with loader resource names: when a combined page
// embeds both builds, 12.xx firmwares use the 12.xx loader and everything else
// uses the all-11/13 loader.
const NR = { SOCKET: 0x61, CONNECT: 0x62, WRITE: 4, CLOSE: 6, MMAP: 0x1dd, MUNMAP: 0x49 };
const DEFAULT_ELF = "ps5-linux-loader.elf";
const FW12_ELF = "ps5-linux-loader-12xx.elf";

function failed(value) {
  return (value.low | 0) === -1;
}

function isTwelve(api) {
  return /^12\./.test(String((api && api.fw) || ""));
}

function isBytes(value) {
  return !!value && typeof value !== "string" &&
    (value instanceof ArrayBuffer || ArrayBuffer.isView(value) ||
      typeof value.byteLength === "number");
}

function asBytes(value) {
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return new Uint8Array(value);
}

// A combined page embeds two loaders. The orchestrator normally passes the
// selected binary as [name, bytes]; the name-only forms remain supported for
// direct use and for the PC host page.
function resolvePayload(api) {
  const args = api && Array.isArray(api.args) ? api.args : [];
  for (let i = 0; i + 1 < args.length; i++) {
    if (typeof args[i] === "string" && isBytes(args[i + 1]))
      return { names: [args[i]], bytes: args[i + 1] };
  }
  if (args.length && isBytes(args[0])) return { names: [], bytes: args[0] };
  if (args.length >= 2)
    return { names: isTwelve(api) ? [args[1], args[0]] : [args[0]] };
  if (args.length === 1) return { names: [args[0]] };
  return { names: isTwelve(api) ? [FW12_ELF, DEFAULT_ELF] : [DEFAULT_ELF] };
}

async function connect(api) {
  const socket = await api.chain.syscall(NR.SOCKET, 2, 1, 0);
  if (failed(socket)) return -1;
  const fd = socket.low | 0;
  const addr = api.p.malloc(16, 1);
  for (let i = 0; i < 16; i++) api.p.write1(addr.add32(i), 0);
  // sockaddr_in: length, AF_INET, port 9021, loopback address.
  [16, 2, 0x23, 0x3d, 127, 0, 0, 1].forEach((v, i) => api.p.write1(addr.add32(i), v));
  try {
    const result = await api.chain.syscall(NR.CONNECT, fd, addr, 16);
    if ((result.low | 0) === 0) return fd;
  } catch (error) {
    await api.chain.syscall(NR.CLOSE, fd);
    throw error;
  }
  await api.chain.syscall(NR.CLOSE, fd);
  return -1;
}

async function loadElf(api, payload) {
  let elfName = payload.names[0] || "embedded Linux loader";
  let bytes = payload.bytes ? asBytes(payload.bytes) : null;

  if (!bytes) {
    for (let i = 0; i < payload.names.length; i++) {
      try {
        const response = await fetch(payload.names[i]);
        if (response.ok) {
          elfName = payload.names[i];
          bytes = new Uint8Array(await response.arrayBuffer());
          break;
        }
      } catch (error) {}
    }
  }
  if (!bytes)
    throw new Error("Could not load " + payload.names.join(" or ") + ".");

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 0x1000 || view.getUint32(0, true) !== 0x464c457f)
    throw new Error(elfName + " is not an ELF binary.");
  const size = bytes.byteLength;
  const mapped = Math.ceil(size / 0x4000) * 0x4000;
  const base = await api.chain.syscall(NR.MMAP, 0, mapped, 3, 0x1002, -1, 0);
  if (failed(base)) throw new Error("Could not map " + elfName + ".");
  try {
    if (typeof api.p.writeBytes === "function") {
      // Bulk copy, one TypedArray.set per memory window.
      const chunk = api.p.memoryWindowSize > 0 ? api.p.memoryWindowSize : 0x10000;
      for (let offset = 0; offset < size; offset += chunk)
        api.p.writeBytes(base.add32(offset), bytes.subarray(offset, Math.min(offset + chunk, size)));
    } else {
      let i = 0;
      for (; i + 4 <= size; i += 4) api.p.write4(base.add32(i), view.getUint32(i, true));
      for (; i < size; i++) api.p.write1(base.add32(i), view.getUint8(i));
    }
    if ((api.p.read4(base) >>> 0) !== 0x464c457f)
      throw new Error(elfName + " copy failed.");
    return { name: elfName, base, size, mapped };
  } catch (error) {
    await api.chain.syscall(NR.MUNMAP, base, mapped);
    throw error;
  }
}

return async function (api) {
  const elf = await loadElf(api, resolvePayload(api));
  await api.log("Autoload: staging " + elf.name + " (" + elf.size + " bytes)...", "info");
  let fd = -1;
  try {
    // Wobkot Relapse brings elfldr up itself; give it a moment to listen.
    for (let attempt = 0; attempt < 50; attempt++) {
      fd = await connect(api);
      if (fd >= 0) break;
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    if (fd < 0) throw new Error("The ELF loader did not start on port 9021.");
    let sent = 0;
    while (sent < elf.size) {
      const want = Math.min(0x10000, elf.size - sent);
      const result = await api.chain.syscall(NR.WRITE, fd, elf.base.add32(sent), want);
      const count = result.low | 0;
      if (count <= 0 || count > want) throw new Error("ELF transfer failed after " + sent + " bytes.");
      sent += count;
    }
    await api.log("Autoload: sent " + sent + " bytes of " + elf.name + " to elfldr.", "success");
  } finally {
    try {
      if (fd >= 0) await api.chain.syscall(NR.CLOSE, fd);
    } finally {
      await api.chain.syscall(NR.MUNMAP, elf.base, elf.mapped);
    }
  }
};
