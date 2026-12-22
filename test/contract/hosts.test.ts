import { readFileSync } from "node:fs";
import { scriptableHost } from "../../src/scriptable/host";
import { fakeHost } from "../fake-host";
import { hostContract } from "./host-contract";

type Shim = (options: Record<string, unknown>) => { globals: Record<string, unknown> };
// eslint-disable-next-line @typescript-eslint/no-implied-eval -- loads the designer's Scriptable stand-in, a classic script
const createScriptable = (new Function(`${readFileSync(new URL("../../designer/shim.js", import.meta.url), "utf8")}; return createScriptable;`) as () => Shim)();

hostContract("the fake host", ({ respond }) => {
  const host = fakeHost({ respond });
  return { host, deliver: (name, text) => host.sent.set(name, text) };
});

hostContract("the Scriptable adapter on the shim", ({ respond }) => {
  const files: Record<string, string> = {};
  const { globals } = createScriptable({ files, respond: async (url: string, request: { method: string; headers: Record<string, string>; body: string | null; timeoutInterval: number }) => respond({ url, method: request.method, headers: request.headers, timeout: request.timeoutInterval, ...(request.body !== null && { body: request.body }) }) });
  Object.assign(globalThis, globals);
  return { host: scriptableHost(), deliver: (name, text) => { files[`/cloud/fitget/${name}.json`] = text; } };
});
