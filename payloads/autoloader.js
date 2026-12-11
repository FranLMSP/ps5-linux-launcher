// PS5 Linux Launcher orchestrator.
//
// 1. Checks if an ELF loader daemon is already listening on loopback port 9021.
//    If it is, the console is already jailbroken: stage the firmware-matched
//    Linux loader and stream it to that loader, then stop. Re-running the
//    kernel exploit is unnecessary and is where the "deserialize" noise came
//    from.
// 2. Checks if the process is already root (uid 0). If so but no ELF loader is
//    listening, stop with an explanation instead of running the exploit twice.
// 3. Pre-fetches the Wobkot Relapse wrapper, the autoload payload and the
//    selected Linux loader before any kernel exploit runs.
// 4. Runs Wobkot Relapse, which brings up elfldr on port 9021.
// 5. Runs autoload.js to stage and stream the Linux loader to elfldr.
//
// Combined pages carry two loader builds. The 12.xx loader has the 12.xx
// offset tables; the all-11/13 loader deliberately does not. The payload args
// are the two resource names (default, 12.xx) in that order.
const NR = {
  SOCKET: 0x61,
  CONNECT: 0x62,
  CLOSE: 6,
  GETUID: 24,
};
const DEFAULT_ELF = "ps5-linux-loader.elf";
const FW12_ELF = "ps5-linux-loader-12xx.elf";

function failed(value) {
  return (value.low | 0) === -1;
}

function isTwelve(api) {
  return /^12\./.test(String((api && api.fw) || ""));
}

function loaderCandidates(api) {
  const args = api && Array.isArray(api.args) ? api.args : [];
  let names;
  if (args.length >= 2) names = isTwelve(api) ? [args[1], args[0]] : [args[0]];
  else if (args.length === 1) names = [args[0]];
  else names = isTwelve(api) ? [FW12_ELF, DEFAULT_ELF] : [DEFAULT_ELF];
  return names.filter((name, index, all) => name && all.indexOf(name) === index);
}

async function fetchText(primary, fallback) {
  try {
    const response = await fetch(primary);
    if (response.ok) return await response.text();
  } catch (error) {}
  if (fallback) {
    try {
      const response = await fetch(fallback);
      if (response.ok) return await response.text();
    } catch (error) {}
  }
  throw new Error("Could not load " + primary + ".");
}

async function fetchElf(names) {
  for (let i = 0; i < names.length; i++) {
    try {
      const response = await fetch(names[i]);
      if (!response.ok) continue;
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength < 0x1000) continue;
      return { name: names[i], bytes };
    } catch (error) {}
  }
  throw new Error("Could not load " + names.join(" or ") + ".");
}

async function isElfldrRunning(api) {
  let fd = -1;
  try {
    const addr = api.p.malloc(16, 1);
    for (let i = 0; i < 16; i++) api.p.write1(addr.add32(i), 0);
    // sockaddr_in: length 16, AF_INET (2), port 9021 (0x233d), 127.0.0.1
    [16, 2, 0x23, 0x3d, 127, 0, 0, 1].forEach((v, i) => api.p.write1(addr.add32(i), v));

    const socket = await api.chain.syscall(NR.SOCKET, 2, 1, 0);
    if (failed(socket)) throw new Error("Could not create the ELF loader probe socket.");
    fd = socket.low | 0;

    const connected = await api.chain.syscall(NR.CONNECT, fd, addr, 16);
    return (connected.low | 0) === 0;
  } finally {
    if (fd >= 0) {
      try { await api.chain.syscall(NR.CLOSE, fd); } catch (error) {}
    }
  }
}

async function isJailbroken(api) {
  try {
    const uid = await api.chain.syscall(NR.GETUID);
    return (uid.low | 0) === 0;
  } catch (error) {
    return false;
  }
}

return async function (api) {
  await api.log("[*] PS5 Linux Launcher initialized", "info");

  const candidates = loaderCandidates(api);
  let elfldrActive;
  try {
    elfldrActive = await isElfldrRunning(api);
  } catch (error) {
    api.stopQueue("Could not check whether the ELF loader is already running");
    throw error;
  }

  if (elfldrActive) {
    try {
      const autoloadCode = await fetchText("payloads/autoload.js", "autoload.js");
      const selected = await fetchElf(candidates);
      await api.log("[*] ELF loader already running; sending " + selected.name +
        " for FW " + ((api && api.fw) || "unknown") + " directly.", "info");
      const result = await api.executePayload(autoloadCode, [selected.name, selected.bytes]);
      if (result && result.failed)
        throw new Error("Could not hand the Linux loader to the already-running ELF loader.");
      api.stopQueue("Linux loader was sent to the already-running ELF loader");
    } catch (error) {
      api.stopQueue("Could not hand the Linux loader to the already-running ELF loader");
      throw error;
    }
    return;
  }

  await api.log("[*] No active ELF loader on 9021.", "info");

  if (await isJailbroken(api)) {
    throw new Error("The process is already jailbroken but no ELF loader is listening on " +
      "127.0.0.1:9021. Reboot the console cleanly and launch the launcher again.");
  }

  // Pre-fetch everything before Relapse takes over the process. A fetch after
  // the kernel exploit is not guaranteed to survive.
  const relapseCode = await fetchText("payloads/relapse.js", "relapse.js");
  const autoloadCode = await fetchText("payloads/autoload.js", "autoload.js");
  const selected = await fetchElf(candidates);
  await api.log("[*] Pre-fetched " + selected.name + " (" + selected.bytes.byteLength + " bytes).", "info");

  await api.log("[*] Starting Wobkot Relapse...", "info");
  const exploitResult = await api.executePayload(relapseCode, []);
  if (exploitResult && exploitResult.failed)
    throw new Error("Wobkot Relapse failed; refusing to send the Linux loader.");

  await api.log("[*] Staging and sending " + selected.name + "...", "info");
  await api.executePayload(autoloadCode, [selected.name, selected.bytes]);
};
