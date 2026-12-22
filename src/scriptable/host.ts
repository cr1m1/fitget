// The host contract on Scriptable's API. The phone runs it for real. The web designer and the Mac widget
// run it on designer/shim.js, which implements the same API.
import type { Host } from "../engine/host";

const local = () => FileManager.local();

function localPath(name: string) {
  const manager = local();
  const folder = manager.joinPath(manager.documentsDirectory(), "fitget");
  if (!manager.fileExists(folder)) manager.createDirectory(folder, true);
  return manager.joinPath(folder, `${name}.json`);
}

/** Scriptable's iCloud folder, where the Mac (setup.mjs) leaves files. Null when Scriptable has no iCloud. */
function cloudPath(name: string) {
  let manager: FileManager;
  try { manager = FileManager.iCloud(); } catch { return null; }
  return manager.joinPath(manager.joinPath(manager.documentsDirectory(), "fitget"), `${name}.json`);
}

export function scriptableHost(): Host {
  return {
    async fetch({ url, method, headers, body, timeout }) {
      const request = new Request(url);
      request.method = method;
      request.headers = headers;
      request.timeoutInterval = timeout;
      if (body) request.body = body;
      const json: unknown = await request.loadJSON();
      return { status: request.response.statusCode, json };
    },
    storage: {
      read(name) {
        const path = localPath(name);
        return local().fileExists(path) ? local().readString(path) : null;
      },
      write(name, text) { local().writeString(localPath(name), text); },
    },
    inbox: {
      async read(name) {
        const path = cloudPath(name);
        if (!path || !FileManager.iCloud().fileExists(path)) return null;
        await FileManager.iCloud().downloadFileFromiCloud(path);
        return FileManager.iCloud().readString(path);
      },
      remove(name) { const path = cloudPath(name); if (path) FileManager.iCloud().remove(path); },
    },
    secrets: {
      get: (key) => (Keychain.contains(key) ? Keychain.get(key) : null),
      set: (key, value) => { Keychain.set(key, value); },
    },
    now: () => Date.now(),
  };
}
