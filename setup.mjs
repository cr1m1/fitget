// Run on your Mac: npm start (or node setup.mjs). Leave it running while you design.
// It puts fitget.js in Scriptable's iCloud folder and opens the designer at http://127.0.0.1:5199.
// In the designer, Sign in with Google and Send to iPhone write into that folder too,
// so the iPhone picks everything up through iCloud with nothing to scan or paste:
//   fitget.js              the script (fitget.min.js, the one-line build: npm run build)
//   fitget/designs.json    every design sent from the designer
//   fitget/login.json      a new Google login, which fitget moves into the phone's Keychain and deletes
// If this Mac has no Scriptable iCloud folder, sign-in shows a QR code for the phone instead,
// and the designer falls back to its QR code for designs.
// Without a Google client file yet, the designer walks you through making one and posts it to /client.
// FITGET_ICLOUD, FITGET_HOME and FITGET_PORT move the iCloud folder, the client file's folder and the port, for tests.
import { createHash, randomBytes } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { extname, join } from "node:path";

const here = import.meta.dirname;
const HOME = process.env.FITGET_HOME ?? here;
const PORT = Number(process.env.FITGET_PORT ?? 5199);
const DIST = join(here, "web/dist");
const ORIGIN = `http://127.0.0.1:${PORT}`;
const REDIRECT = ORIGIN; // Google surely accepts a bare loopback address for desktop clients, so sign-in returns to /
const ICLOUD = process.env.FITGET_ICLOUD ?? join(homedir(), "Library/Mobile Documents/iCloud~dk~simonbs~Scriptable/Documents"); // the variable is for trying it out
const SCOPES = ["sleep", "health_metrics_and_measurements", "nutrition", "activity_and_fitness"]
  .map((s) => `https://www.googleapis.com/auth/googlehealth.${s}.readonly`);

/**
 * Checks a client file from Google Cloud and returns its `installed` part, or throws a sentence that says
 * what to fix. Runs the moment the file arrives, so mistakes show while the console is still open.
 */
export function checkClient(text) {
  let file;
  try { file = JSON.parse(text); } catch { throw new Error("That isn't a JSON file. Download the client's JSON from Google Cloud and try again."); }
  if (file?.web) throw new Error("That's a Web application client. fitget needs a Desktop app client: create one under Clients and download its JSON.");
  const client = file?.installed;
  if (!client) throw new Error("That isn't a Google OAuth client file. Download it from Clients in Google Auth Platform.");
  if (typeof client.client_id !== "string" || !client.client_id.endsWith(".apps.googleusercontent.com")) throw new Error("The file has no valid client ID. Download it again from Google Cloud.");
  if (typeof client.client_secret !== "string" || !client.client_secret) throw new Error("The file has no client secret. Create a new secret for the client in Google Cloud, then download the JSON again.");
  return client;
}

/** The client file in the fitget folder, or null when there is none yet. */
function loadClient() {
  const file = readdirSync(HOME).find((f) => /^client_secret.*\.json$/.test(f));
  return file ? checkClient(readFileSync(join(HOME, file), "utf8")) : null;
}

/** Writes through a temporary file, so iCloud never syncs half a file. */
function writeCloud(name, text) {
  const path = join(ICLOUD, name);
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(`${path}.tmp`, text);
  renameSync(`${path}.tmp`, path);
}

function installScript() {
  const source = join(here, "fitget.min.js"); // one line, so a paste can't break it
  if (existsSync(ICLOUD)) {
    copyFileSync(source, join(ICLOUD, "fitget.js"));
    return "fitget is in Scriptable. iCloud can take a minute to bring it to your iPhone.";
  }
  execFileSync("pbcopy", { input: readFileSync(source), env: { ...process.env, LANG: "en_US.UTF-8" } });
  return "Scriptable's iCloud folder isn't on this Mac, so the script is on your clipboard. In Scriptable on your iPhone, open fitget (or tap + and name it fitget), then replace everything with it.";
}

/** A sent design replaces any earlier one with the same size and name, and goes last, so it counts as newest. */
function sendDesign(design) {
  const path = join(ICLOUD, "fitget/designs.json");
  const same = (d) => d.size === design.size && d.name.trim().toLowerCase() === design.name.trim().toLowerCase();
  const designs = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : [];
  writeCloud("fitget/designs.json", JSON.stringify([...designs.filter((d) => !same(d)), design]));
}

/** macOS draws the QR code, so its contents never leave this computer. */
function qrCode(message) {
  const jxa = `
    ObjC.import("AppKit"); ObjC.import("CoreImage");
    function run([message]) {
      const filter = $.CIFilter.filterWithName("CIQRCodeGenerator");
      filter.setValueForKey($(message).dataUsingEncoding($.NSUTF8StringEncoding), "inputMessage");
      filter.setValueForKey($("L"), "inputCorrectionLevel");
      const image = filter.outputImage.imageByApplyingTransform($.CGAffineTransformMakeScale(8, 8));
      const png = $.NSBitmapImageRep.alloc.initWithCIImage(image).representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $({}));
      return png.base64EncodedStringWithOptions(0).js;
    }`;
  return execFileSync("osascript", ["-l", "JavaScript", "-e", jxa, message], { encoding: "utf8" }).trim();
}

const page = (body) => `<!doctype html><meta charset="utf-8"><title>fitget</title><style>
  :root { color-scheme: light dark }
  body { font: 17px/1.45 -apple-system, sans-serif; max-width: 24rem; margin: 10vh auto; padding: 0 1rem; text-align: center }
  img { width: 100%; box-sizing: border-box; padding: 16px; background: #fff; border-radius: 24px; image-rendering: pixelated }
  a, button { font: inherit; display: inline-block; padding: .5rem 1rem; border-radius: 99px; border: 0; background: #6a4ce2; color: #fff; cursor: pointer; text-decoration: none }
</style>${body}`;

const qrPage = (link) => page(`
  <h1>Scan with your iPhone</h1>
  <p>Point the Camera app at this code and tap the link. It opens fitget in Scriptable and signs it in.</p>
  <img alt="Sign-in QR code" src="data:image/png;base64,${qrCode(link)}">
  <p>It works once and expires in a few minutes.</p>
  <button onclick="navigator.clipboard.writeText(${JSON.stringify(link).replaceAll('"', "&quot;")}).then(() => this.textContent = 'Copied. Now run fitget in Scriptable')">Camera not working? Copy the link</button>`);

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml" };

const readBody = async (req) => { let body = ""; for await (const chunk of req) body += chunk; return body; };

export function main({ open = !process.argv.includes("--no-open") } = {}) {
  if (!existsSync(join(DIST, "index.html"))) throw new Error("The designer isn't built yet. Run npm run build:web, or start with npm start.");
  let client = loadClient();
  const pending = new Map(); // sign-in state → PKCE verifier, for sign-ins started from this run

  const handlers = {
    "GET /status": (req, res) => json(res, 200, { icloud: existsSync(ICLOUD), client: client ? { ok: true, project: client.project_id ?? null } : null }),

    "POST /client": async (req, res) => {
      if (req.headers.origin !== ORIGIN) return json(res, 403, { error: "Wrong origin" });
      const text = await readBody(req);
      let checked;
      try { checked = checkClient(text); } catch (error) { return json(res, 400, { error: error.message }); }
      writeFileSync(join(HOME, "client_secret_fitget.json"), text, { mode: 0o600 });
      client = checked;
      console.log(`Saved the Google client for project ${checked.project_id ?? "(unnamed)"}.`);
      json(res, 200, { ok: true });
    },

    "GET /sign-in": (req, res) => {
      if (!client) return res.writeHead(302, { location: "/?setup" }).end();
      const state = randomBytes(16).toString("base64url");
      const verifier = randomBytes(32).toString("base64url");
      pending.set(state, verifier);
      const url = "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({
        client_id: client.client_id,
        redirect_uri: REDIRECT,
        response_type: "code",
        scope: SCOPES.join(" "),
        code_challenge: createHash("sha256").update(verifier).digest("base64url"),
        code_challenge_method: "S256",
        access_type: "offline",
        prompt: "consent", // without this, Google may leave out the lasting login on a repeat sign-in
        state,
      });
      res.writeHead(302, { location: url }).end();
    },

    signedIn: async (req, res, query) => {
      const verifier = pending.get(query.get("state"));
      if (!verifier) return res.writeHead(404).end();
      pending.delete(query.get("state"));
      const granted = new Set((query.get("scope") ?? "").split(" "));
      const problem = !query.has("code") ? `Google refused the sign-in (${query.get("error")}).`
        : SCOPES.some((s) => !granted.has(s)) ? "fitget needs all four permissions. Sign in again and tick every box."
        : null;
      if (problem) return html(res, page(`<h1>Not signed in</h1><p>${problem.replaceAll("<", "&lt;")}</p><a href="/sign-in">Try again</a>`));

      const values = { code: query.get("code"), verifier, redirect: REDIRECT, id: client.client_id, secret: client.client_secret };
      if (!existsSync(ICLOUD)) {
        const link = "scriptable:///run/fitget?" + Object.entries(values).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
        return html(res, qrPage(link));
      }
      const token = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        body: new URLSearchParams({
          client_id: client.client_id, client_secret: client.client_secret, grant_type: "authorization_code",
          code: values.code, code_verifier: verifier, redirect_uri: REDIRECT,
        }),
      }).then((r) => r.json());
      if (!token.refresh_token) return html(res, page(`<h1>Not signed in</h1><p>Google didn't send a lasting login (${String(token.error_description ?? token.error ?? "no details").replaceAll("<", "&lt;")}).</p><a href="/sign-in">Try again</a>`));
      // The same shape fitget keeps in the phone's Keychain.
      writeCloud("fitget/login.json", JSON.stringify({
        clientId: client.client_id, clientSecret: client.client_secret, refreshToken: token.refresh_token,
        accessToken: token.access_token, expiresAt: Date.now() + token.expires_in * 1000,
      }));
      console.log("Signed in. The login is on its way to your iPhone through iCloud.");
      html(res, page(`<h1>Signed in</h1><p>Your iPhone gets the login through iCloud. fitget moves it into the phone's Keychain the next time it runs, and deletes it from iCloud.</p><a href="/">Back to the designer</a>`));
    },

    "POST /design": async (req, res) => {
      // Only the designer on this origin may send. Another website could otherwise post here from your browser.
      if (req.headers.origin !== ORIGIN) return json(res, 403, { error: "Wrong origin" });
      if (!existsSync(ICLOUD)) return json(res, 409, { error: "No Scriptable iCloud folder on this Mac" });
      const design = JSON.parse(await readBody(req));
      installScript(); // so the phone's script always knows the blocks this designer offers
      sendDesign(design);
      console.log(`Sent "${design.name}" (${design.size}).`);
      json(res, 200, { ok: true });
    },
  };

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, ORIGIN);
    try {
      const handler = url.pathname === "/" && url.searchParams.has("state") ? handlers.signedIn : handlers[`${req.method} ${url.pathname}`];
      if (handler) return await handler(req, res, url.searchParams);
      const file = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
      if (req.method !== "GET" || !/^(assets\/)?[\w.-]+$/.test(file) || file.includes("..") || !existsSync(join(DIST, file))) return res.writeHead(404).end();
      res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream", "cache-control": file.startsWith("assets/") ? "max-age=31536000, immutable" : "no-store" });
      res.end(readFileSync(join(DIST, file)));
    } catch (error) {
      console.error(error);
      if (!res.headersSent) json(res, 500, { error: error.message });
    }
  });
  server.on("error", (error) => {
    console.error(error.code === "EADDRINUSE" ? `Port ${PORT} is busy. Is fitget already running? Open ${ORIGIN}` : error.message);
    process.exit(1);
  });
  server.listen(PORT, "127.0.0.1", () => {
    console.log(installScript());
    console.log(`\nThe designer is open at ${ORIGIN}. Leave this running while you design. Ctrl-C stops it.`);
    if (!client) console.log("There's no Google client file yet. The designer shows you how to make one.");
    if (open) spawn("open", [ORIGIN], { stdio: "ignore" }).on("error", () => {});
  });
  return server;
}

const json = (res, status, value) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
const html = (res, body) => res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(body);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--install")) console.log(installScript());
  else main();
}
