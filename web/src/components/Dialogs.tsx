import qrcode from "qrcode-generator";
import { useEffect, useRef, useState } from "react";
import script from "../../../fitget.min.js?raw";
import { type Design, HealthData, METRICS, packDesign, today } from "../engine";
import { sendClient } from "../server";
import { Dialog } from "./Dialog";

const base64 = (text: string) => btoa(String.fromCharCode(...new TextEncoder().encode(text))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
export const designLink = (design: Design) => `scriptable:///run/fitget?design=${base64(JSON.stringify(packDesign(design)))}`;

async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

function QrCode({ text }: { text: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    const pen = el?.getContext("2d");
    if (!el || !pen) return;
    const code = qrcode(0, "L");
    code.addData(text);
    code.make();
    const count = code.getModuleCount();
    el.width = el.height = (count + 4) * 6;
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, el.width, el.height);
    pen.fillStyle = "#000";
    for (let y = 0; y < count; y++) for (let x = 0; x < count; x++) if (code.isDark(y, x)) pen.fillRect((x + 2) * 6, (y + 2) * 6, 6, 6);
  }, [text]);
  return <canvas id="qr" ref={canvas} role="img" aria-label="QR code that adds this design to your iPhone" />;
}

/** Without iCloud: a QR code and links that carry the design to the phone. */
export function SendDialog({ design, open, onClose }: { design: Design; open: boolean; onClose: () => void }) {
  const [copied, setCopied] = useState("");
  const link = designLink(design);
  const copy = (text: string, done: string) => { void copyText(text).then((ok) => { setCopied(ok ? done : "Your browser blocked copying. Click the page and try again."); }); };
  return (
    <Dialog id="send" open={open} onClose={() => { setCopied(""); onClose(); }} title={`Send "${design.name}" to your iPhone`}>
      <div className="send">
        <div><QrCode text={link} /><p className="soft" style={{ marginTop: 10 }}>The code holds the design only, never health data or your sign-in.</p></div>
        <ol>
          <li><strong>Update the script once</strong><span className="soft">Replace everything in the fitget script in Scriptable with this version. Skip it if you've done this before.</span><br />
            <button type="button" id="copyScript" onClick={() => { copy(script, "Script copied. If your devices share a clipboard, paste it on your iPhone now."); }}>Copy script</button></li>
          <li><strong>Scan the code</strong><span className="soft">Use the iPhone Camera and tap the link. Or copy the link, run fitget in Scriptable and choose “Paste a design link”.</span><br />
            <button type="button" id="copyLink" onClick={() => { copy(link, "Link copied."); }}>Copy link</button>
            {navigator.userAgent.includes('iPhone') && <a className="button" href={link}>Open in Scriptable</a>}</li>
          <li><strong>Add the widget</strong><span className="soft">Add a {design.size} Scriptable widget, touch and hold it, choose Edit Widget, set Script to fitget and type {design.name} as the Parameter.</span></li>
        </ol>
      </div>
      <p role="status" className="soft">{copied}</p>
    </Dialog>
  );
}

export function SentDialog({ design, open, onClose }: { design: Design; open: boolean; onClose: () => void }) {
  return (
    <Dialog id="sent" open={open} onClose={onClose} title={`"${design.name}" is on its way to your iPhone`}>
      <p>iCloud brings it to Scriptable in about a minute. Your widget redraws the next time iOS refreshes it. To see it now, touch and hold the widget, choose Edit Widget, then tap outside.</p>
      <h3>No fitget widget yet?</h3>
      <p className="soft">Touch and hold your Home Screen, tap Edit, then Add Widget. Choose Scriptable, the {design.size} size, and Add Widget. Touch and hold the new widget, choose Edit Widget, and set Script to fitget.</p>
      <p className="soft" style={{ marginTop: 6 }}>Designs show on Home Screen widgets. A fitget widget on the Lock Screen always shows the same short summary.</p>
      <h3>Widget asks you to sign in?</h3>
      <p className="soft">Choose Sign in with Google at the top of this page. The login reaches your iPhone through iCloud too.</p>
    </Dialog>
  );
}

/** Reads the history the phone copies with "Copy my data for the designer". */
export function parseHistory(text: string): HealthData | null {
  try {
    const { fitgetHistory, history } = JSON.parse(text) as { fitgetHistory?: number; history?: ConstructorParameters<typeof HealthData>[0] };
    if (fitgetHistory !== 1 || !history) return null;
    const mine = new HealthData(history, today());
    for (const id of Object.keys(METRICS)) mine.now(id);
    return mine;
  } catch {
    return null;
  }
}

export function DataDialog({ open, usingSample, onClose, onData, onSample }: { open: boolean; usingSample: boolean; onClose: () => void; onData: (d: HealthData) => void; onSample: () => void }) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  return (
    <Dialog id="data" open={open} onClose={() => { setText(""); setError(""); onClose(); }} title="Preview with your data">
      <p>Run fitget in Scriptable and choose “Copy my data for the designer”. Paste it here. If your devices share a clipboard, paste works straight on the Mac.</p>
      <p className="soft" style={{ margin: "8px 0 14px" }}>It stays in this tab's memory and is gone when you reload.</p>
      <textarea id="paste" aria-label="Your fitget data" spellCheck={false} value={text} onChange={(e) => { setText(e.target.value); }} />
      <p role="alert" style={{ margin: "8px 0" }}>{error}</p>
      <div className="row">
        <button type="button" className="main" id="useData" onClick={() => {
          const mine = parseHistory(text);
          if (!mine) { setError("That isn't fitget data, or part of it is missing. Copy it again on your iPhone."); return; }
          setText(""); onData(mine);
        }}>Show my data</button>
        {!usingSample && <button type="button" id="useSample" onClick={onSample}>Use sample data</button>}
      </div>
    </Dialog>
  );
}

const SCOPES = ["sleep", "health_metrics_and_measurements", "nutrition", "activity_and_fitness"].map((s) => `https://www.googleapis.com/auth/googlehealth.${s}.readonly`);

/** Guides the person through making their own Google client, and checks the file the moment it arrives. */
export function SetupDialog({ open, onClose, onReady }: { open: boolean; onClose: () => void; onReady: () => void }) {
  const [problem, setProblem] = useState("");
  const [done, setDone] = useState(false);
  const take = async (file: File | undefined) => {
    if (!file) return;
    setProblem("");
    const result = await sendClient(await file.text());
    if (result.ok) { setDone(true); onReady(); } else setProblem(result.error);
  };
  const link = (href: string, text: string) => <a href={href} target="_blank" rel="noreferrer">{text}</a>;
  return (
    <Dialog id="setup" open={open} onClose={() => { setProblem(""); setDone(false); onClose(); }} title="Set up Google sign-in">
      <p className="soft">fitget reads your data with your own Google Cloud project, so no one else's server sees it. This takes about five minutes, once.</p>
      <ol className="steps">
        <li><strong>Create a project</strong><span className="soft">In the {link("https://console.cloud.google.com/projectcreate", "Google Cloud console")}, create a project. Any name works.</span></li>
        <li><strong>Turn on the Google Health API</strong><span className="soft">Open {link("https://console.cloud.google.com/apis/library", "APIs & Services, Library")}, search for Google Health API and choose Enable.</span></li>
        <li><strong>Set up the consent screen</strong><span className="soft">Open {link("https://console.cloud.google.com/auth/overview", "Google Auth Platform")}. Choose the External audience and add your own Google account as a test user.</span></li>
        <li><strong>Add the four scopes</strong><span className="soft">Under Data access, add these:</span>
          <code className="scopes">{SCOPES.join("\n")}</code>
          <button type="button" onClick={() => { void copyText(SCOPES.join(",")); }}>Copy scopes</button></li>
        <li><strong>Create a Desktop app client</strong><span className="soft">Under {link("https://console.cloud.google.com/auth/clients", "Clients")}, create a client of type Desktop app, then download its JSON file.</span></li>
        <li><strong>Drop the file here</strong>
          <label className="drop" onDragOver={(e) => { e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); void take(e.dataTransfer.files[0]); }}>
            <span>{done ? "Your client is ready. You can sign in now." : "Drop client_secret….json here, or choose it"}</span>
            <input id="clientFile" type="file" accept="application/json,.json" onChange={(e) => { void take(e.target.files?.[0]); }} />
          </label>
          {problem && <p role="alert" className="problem">{problem}</p>}</li>
      </ol>
      {done && <a className="button main" id="goSignIn" href="/sign-in">Sign in with Google</a>}
    </Dialog>
  );
}
