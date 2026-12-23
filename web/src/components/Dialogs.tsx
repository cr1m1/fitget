import qrcode from "qrcode-generator";
import { type ReactNode, useEffect, useRef, useState } from "react";
import script from "../../../fitget.min.js?raw";
import { type Design, HealthData, METRICS, packDesign, today } from "../engine";
import { type Delivery, sendClient } from "../server";
import { Dialog } from "./Dialog";
import { Icon } from "./Icon";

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

/** A button that copies text and says so. */
function CopyButton({ id, text, children }: { id: string; text: string; children: string }) {
  const [state, setState] = useState<"ready" | "copied" | "blocked">("ready");
  useEffect(() => {
    if (state === "ready") return;
    const timer = setTimeout(() => { setState("ready"); }, 3000);
    return () => { clearTimeout(timer); };
  }, [state]);
  return (
    <button type="button" className="small" id={id} onClick={() => { void copyText(text).then((ok) => { setState(ok ? "copied" : "blocked"); }); }}>
      <Icon name={state === "copied" ? "check" : "copy"} /> <span role="status">{state === "copied" ? "Copied" : state === "blocked" ? "Your browser blocked copying" : children}</span>
    </button>
  );
}

function Step({ title, children }: { title: string; children: ReactNode }) {
  return <li><strong>{title}</strong>{children}</li>;
}

/** The part only a person can do on the phone, with the filled-in settings to compare with. */
function PhoneSteps({ design }: { design: Design }) {
  const size = design.size.charAt(0).toUpperCase() + design.size.slice(1);
  return (
    <>
      <Step title="Add a Scriptable widget"><p>Touch and hold your Home Screen. Tap <b>Edit</b>, then <b>Add Widget</b>. Search for <b>Scriptable</b>, swipe to the <b>{size}</b> size and tap <b>Add Widget</b>.</p></Step>
      <Step title="Open its settings"><p>Touch and hold the new widget, then tap <b>Edit Widget</b>.</p></Step>
      <Step title="Fill in two fields">
        <p>Tap <b>Script</b> and pick <b>fitget</b>. Tap <b>Parameter</b> and type the name of this design:</p>
        <dl className="settings">
          <div><dt>Script</dt><dd>fitget</dd></div>
          <div className="rest"><dt>When Interacting</dt><dd>Open App</dd></div>
          <div><dt>Parameter</dt><dd id="parameter">{design.name}</dd><CopyButton id="copyName" text={design.name}>Copy</CopyButton></div>
        </dl>
        <p>Leave Parameter empty and the widget always shows the newest {design.size} design you sent. On a Mac&rsquo;s desktop, add <b>, mac</b> after the name so it fits there.</p>
      </Step>
    </>
  );
}

/** After Send to iPhone: how it went, then every step left to do by hand. */
export function SendDialog({ design, delivery, signIn, onRetry, onClose }: { design: Design; delivery: Delivery | null; signIn: ReactNode; onRetry: () => void; onClose: () => void }) {
  const link = designLink(design);
  const how = delivery?.how;
  const title = how === "failed" ? `"${design.name}" wasn't sent` : how === "code" ? `Bring "${design.name}" to your iPhone` : `"${design.name}" is on its way to your iPhone`;
  return (
    <Dialog id="send-guide" open={delivery !== null} onClose={onClose} title={title}>
      {delivery?.how === "failed" ? (
        <><p className="problem" role="alert">{delivery.reason}</p><button type="button" className="main" onClick={onRetry}>Try again</button></>
      ) : (
        <>
          <p className="soft">{how === "code" ? "Scriptable's iCloud folder isn't on this computer, so your iPhone's camera does the work."
            : "iCloud needs about a minute. Already have this widget? Then you're done. Otherwise, pick up your iPhone."}</p>
          {signIn}
          <ol>
            {how === "code" && (
              <>
                <Step title="Put fitget in Scriptable"><p>Install Scriptable from the App Store. Copy the script here, tap <b>+</b> in Scriptable on your iPhone, paste, and name it <b>fitget</b>. You do this once.</p>
                  <CopyButton id="copyScript" text={script}>Copy script</CopyButton></Step>
                <Step title="Scan this with your iPhone's camera"><p>Tap the link that appears. The code holds the design only, never your health data.</p>
                  <QrCode text={link} />
                  <CopyButton id="copyLink" text={link}>Copy link</CopyButton>
                  {navigator.userAgent.includes("iPhone") && <a className="button small" href={link}>Open in Scriptable</a>}</Step>
              </>
            )}
            <PhoneSteps design={design} />
          </ol>
        </>
      )}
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
      <p className="soft">It stays in this tab's memory and is gone when you reload.</p>
      <textarea id="paste" aria-label="Your fitget data" spellCheck={false} value={text} onChange={(e) => { setText(e.target.value); }} />
      {error && <p role="alert" className="problem">{error}</p>}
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
    <Dialog id="setup" open={open} onClose={() => { setProblem(""); setDone(false); onClose(); }} title="Connect Google Health">
      <p className="soft">fitget reads your data with your own Google Cloud project, so no one else's server sees it. This takes about five minutes, once.</p>
      <ol>
        <Step title="Create a project"><p>In the {link("https://console.cloud.google.com/projectcreate", "Google Cloud console")}, create a project. Any name works.</p></Step>
        <Step title="Turn on the Google Health API"><p>Open the {link("https://console.cloud.google.com/apis/library/browse?q=google%20health%20api", "API Library")}, choose Google Health API, then Enable.</p></Step>
        <Step title="Set up the consent screen"><p>Open {link("https://console.cloud.google.com/auth/overview", "Google Auth Platform")}. Choose External, then add your own Google account as a test user.</p></Step>
        <Step title="Add four permissions"><p>Under {link("https://console.cloud.google.com/auth/scopes", "Data access")}, choose Add or remove scopes, paste these under Manually add scopes, and save.</p>
          <CopyButton id="copyScopes" text={SCOPES.join(",\n")}>Copy permissions</CopyButton></Step>
        <Step title="Create a client"><p>Under {link("https://console.cloud.google.com/auth/clients", "Clients")}, create a client of the type Desktop app, then download its JSON file.</p></Step>
        <li><strong>Give fitget the file</strong><p>It checks the file right away.</p>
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
