(async () => {
  const $ = (id) => document.getElementById(id);
  let api;
  await fitgetEngine(createScriptable().globals, (exports) => { api = exports; });
  const { METRICS, BLOCKS, SIZES, THEMES, HUES, HealthData, GAP, PADDING } = api;
  const today = api.localDay(new Date());
  const sample = new HealthData(sampleHistory(today), today);

  // ---------- State ----------

  const memory = {
    read(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
    write(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage can be off */ } },
  };
  const valid = (design) => { try { return api.checkDesign(structuredClone(design)); } catch { return null; } };
  const copy = (design) => structuredClone(design);

  let d = sample;
  let design = valid(memory.read("fitget.draft")) ?? copy(PRESETS[0]);
  let selected = null; // index of the selected block
  let target = null; // empty cell picked for the next block
  let look = memory.read("fitget.look", "light");
  let tab = "Blocks";
  let group = "All";
  let past = [];
  let future = [];
  const saved = () => memory.read("fitget.saved", []).filter(valid);

  /** Runs a change to the design and makes it undoable. */
  function change(edit) {
    const before = JSON.stringify(design);
    edit();
    if (JSON.stringify(design) === before) return;
    past = [...past.slice(-99), before];
    future = [];
    memory.write("fitget.draft", design);
  }
  function step(from, to) {
    if (!from.length) return;
    to.push(JSON.stringify(design));
    design = JSON.parse(from.pop());
    selected = target = null;
    memory.write("fitget.draft", design);
    say("");
    draw();
  }

  // ---------- Grid ----------

  const covers = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const fits = (area, skip) => {
    const { cols, rows } = SIZES[design.size];
    return area.x >= 0 && area.y >= 0 && area.x + area.w <= cols && area.y + area.h <= rows && !design.items.some((it, i) => i !== skip && covers(it, area));
  };
  /** The first free place for a block, closest to a wanted cell. */
  function room(w, h, near = { x: 0, y: 0 }, skip) {
    const { cols, rows } = SIZES[design.size];
    const places = [];
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (fits({ x, y, w, h }, skip)) places.push({ x, y });
    const away = (p) => Math.abs(p.x - near.x) + Math.abs(p.y - near.y);
    return places.sort((a, b) => away(a) - away(b))[0] ?? null;
  }
  const origin = ({ x, y }) => {
    const one = api.areaSize(design.size, { w: 1, h: 1 });
    return [PADDING + x * (one.width + GAP), PADDING + y * (one.height + GAP)];
  };

  // ---------- Actions ----------

  function say(message) { $("status").innerHTML = ""; if (message) $("status").append(Object.assign(document.createElement("span"), { textContent: message })); }

  function add(block, near = target) {
    const sizes = BLOCKS[block].sizes;
    const preferred = [...sizes].sort((a, b) => (a.join() === "2,2" ? -1 : 0) - (b.join() === "2,2" ? -1 : 0));
    for (const [w, h] of preferred) {
      const place = near && !fits({ ...near, w, h }) && sizes.some(([a, b]) => fits({ ...near, w: a, h: b })) ? null : room(w, h, near ?? undefined);
      if (!place) continue;
      change(() => design.items.push({ block, ...place, w, h }));
      selected = design.items.length - 1;
      target = null;
      say("");
      return draw();
    }
    say(design.size === "large" ? "No room. Remove or shrink a block first." : "No room. Remove a block or pick a larger widget.");
  }
  function remove(index) {
    change(() => design.items.splice(index, 1));
    selected = null;
    draw();
  }
  /** Moves a block to a cell, swapping with a block of the same size that is there. */
  function move(index, x, y) {
    const it = design.items[index];
    const other = design.items.find((o, i) => i !== index && o.x === x && o.y === y && o.w === it.w && o.h === it.h);
    if (other) change(() => { [other.x, other.y, it.x, it.y] = [it.x, it.y, x, y]; });
    else if (fits({ ...it, x, y }, index)) change(() => Object.assign(it, { x, y }));
    else say("That spot is taken.");
    draw();
  }
  function resize(index, w, h) {
    const it = design.items[index];
    const place = room(w, h, it, index);
    if (!place) return say("No room for that size.");
    change(() => Object.assign(it, place, { w, h }));
    say("");
    draw();
  }
  function setSize(size) {
    const { cols, rows } = SIZES[size];
    const keep = design.items.filter((it) => it.x + it.w <= cols && it.y + it.h <= rows);
    const lost = design.items.length - keep.length;
    change(() => { design.size = size; design.items = keep; });
    selected = target = null;
    say(lost ? `${lost} ${lost === 1 ? "block" : "blocks"} didn't fit. Undo brings ${lost === 1 ? "it" : "them"} back.` : "");
    draw();
  }
  function setOption(key, value, standard) {
    const it = design.items[selected];
    change(() => {
      const options = { ...it.options, [key]: value };
      if (value === undefined || value === standard) delete options[key];
      if (key === "metric") delete options.goal; // a goal belongs to its metric
      it.options = options;
      if (!Object.keys(options).length) delete it.options;
    });
    draw();
  }
  function open(next) {
    change(() => { design = copy(next); });
    selected = target = null;
    say("");
    draw();
    if (innerWidth <= 1080) scrollTo({ top: 0 });
  }

  // ---------- Drawing ----------

  const scheme = (theme) => (THEMES[theme].mode === "auto" ? look : THEMES[theme].mode);
  const mount = (parent, element, width, height, scale, theme) => {
    element.classList.add("widget");
    Object.assign(element.style, { width: `${width}px`, height: `${height}px`, transform: `scale(${scale})` });
    if (THEMES[theme]?.transparent) Object.assign(element.style, { background: "rgb(20 20 24 / .38)", backdropFilter: "blur(14px)" });
    Object.assign(parent.style, { width: `${width * scale}px`, height: `${height * scale}px` });
    parent.append(element);
    fitText(element);
  };
  const button = (label, props, onclick) => Object.assign(document.createElement("button"), { type: "button", textContent: label, onclick, ...props });
  const pressed = (element, on) => { element.setAttribute("aria-pressed", String(on)); return element; };
  const ui = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[`ui.${name}`]}</svg>`;

  function drawCanvas() {
    const canvas = $("canvas");
    const focus = canvas.contains(document.activeElement) ? document.activeElement.id : null;
    canvas.replaceChildren();
    const [width, height] = api.widgetSize(design.size);
    const stage = $("stage");
    const scale = Math.min(1.7, (stage.clientWidth - 32) / width, Math.max(220, innerWidth > 1080 ? stage.clientHeight - 100 : innerHeight * 0.36) / height);
    const element = renderWidget(api.drawDesign(copy(design), d), scheme(design.theme));
    mount(canvas, element, width, height, scale, design.theme);

    const layer = document.createElement("div");
    Object.assign(layer.style, { position: "absolute", inset: 0, width: `${width}px`, height: `${height}px`, transform: `scale(${scale})`, transformOrigin: "0 0", color: scheme(design.theme) === "dark" ? "#fff" : "#161616" });
    const put = (el, area) => {
      const [left, top] = origin(area);
      const size = api.areaSize(design.size, area);
      Object.assign(el.style, { left: `${left}px`, top: `${top}px`, width: `${size.width}px`, height: `${size.height}px` });
      layer.append(el);
      return el;
    };
    const { cols, rows } = SIZES[design.size];
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      if (!fits({ x, y, w: 1, h: 1 })) continue;
      const on = target?.x === x && target?.y === y;
      const cell = put(button("+", { id: `cell-${x}-${y}`, className: on ? "cell on" : "cell" }, () => {
        target = on ? null : { x, y };
        selected = null;
        tab = "Blocks";
        say(on ? "" : "Pick a block to put here.");
        draw();
      }), { x, y, w: 1, h: 1 });
      cell.setAttribute("aria-label", `Empty cell, column ${x + 1}, row ${y + 1}`);
      pressed(cell, on);
    }
    design.items.forEach((it, index) => {
      const hit = put(pressed(button("", { id: `block-${index}`, className: "hit" }), index === selected), it);
      hit.setAttribute("aria-label", `${BLOCKS[it.block].name}, column ${it.x + 1}, row ${it.y + 1}. Arrow keys move it, Delete removes it.`);
      hit.onkeydown = (event) => {
        const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
        if (by) { event.preventDefault(); selected = index; move(index, it.x + by[0], it.y + by[1]); }
        if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); remove(index); }
      };
      hit.onclick = () => { if (hit.dragged) return; selected = selected === index ? null : index; target = null; say(""); draw(); };
      hit.onpointerdown = (down) => {
        if (down.button) return;
        hit.setPointerCapture(down.pointerId);
        hit.dragged = false;
        hit.onpointermove = (event) => {
          const [dx, dy] = [(event.clientX - down.clientX) / scale, (event.clientY - down.clientY) / scale];
          if (!hit.dragged && Math.hypot(dx, dy) < 6) return;
          hit.dragged = true;
          Object.assign(hit.style, { transform: `translate(${dx}px,${dy}px)`, background: "rgb(255 106 72 / .4)", cursor: "grabbing", zIndex: 3 });
        };
        hit.onpointerup = hit.onpointercancel = (event) => {
          hit.onpointermove = null;
          if (!hit.dragged) return;
          if (event.type === "pointercancel") return draw();
          const one = api.areaSize(design.size, { w: 1, h: 1 });
          selected = index;
          const x = it.x + Math.round((event.clientX - down.clientX) / scale / (one.width + GAP));
          const y = it.y + Math.round((event.clientY - down.clientY) / scale / (one.height + GAP));
          // The click that follows a drag must not toggle the selection.
          setTimeout(() => move(index, x, y));
        };
      };
    });
    canvas.append(layer);
    if (focus) $(focus)?.focus();
  }

  function field(label, control) {
    const el = document.createElement("label");
    el.append(label, control);
    return el;
  }
  function picker(id, value, entries, onchange) {
    const select = Object.assign(document.createElement("select"), { id });
    for (const [v, name] of entries) select.append(new Option(name, v, false, v === value));
    select.onchange = () => onchange(entries[select.selectedIndex][0]);
    return select;
  }
  function group_(title, className, children) {
    const el = document.createElement("fieldset");
    const box = Object.assign(document.createElement("div"), { className });
    box.append(...children);
    el.append(Object.assign(document.createElement("legend"), { textContent: title }), box);
    return el;
  }
  const heading = (title, about) => {
    const box = document.createElement("div");
    box.append(Object.assign(document.createElement("h2"), { textContent: title }), Object.assign(document.createElement("p"), { className: "soft", textContent: about }));
    return box;
  };
  const NAMES = { metric: "Shows", second: "Second", third: "Third", other: "Against", when: "Compare", range: "Period", goal: "Daily goal", set: "Metrics" };

  function drawInspector() {
    const panel = $("inspector");
    const focus = panel.contains(document.activeElement) ? document.activeElement.id : null;
    const options = Object.assign(document.createElement("div"), { id: "options" });
    options.style.cssText = "display:grid;gap:14px";
    if (selected === null) {
      options.append(
        group_("Theme", "swatches", Object.entries(THEMES).map(([id, theme]) => {
          const swatch = pressed(button("", { id: `theme-${id}`, title: theme.name }, () => { change(() => { design.theme = id; }); draw(); }), design.theme === id);
          swatch.setAttribute("aria-label", theme.name);
          swatch.style.background = theme.transparent ? "linear-gradient(135deg,var(--stage) 50%,var(--sun) 50%)" : theme.colors ? theme.colors[0] : "linear-gradient(90deg,#fff 50%,#191919 50%)";
          if (!theme.transparent) swatch.style.outline = "1px solid var(--line)";
          return swatch;
        })),
        group_("Preview as", "seg", ["light", "dark"].map((id) => pressed(button(id === "light" ? "Light" : "Dark", { id: `look-${id}` }, () => { look = id; memory.write("fitget.look", id); draw(); }), look === id))),
      );
      const start = design.items.length ? [] : [button("Start from a ready-made design", { id: "toDesigns" }, () => { tab = "Designs"; draw(); })];
      panel.replaceChildren(heading("Whole widget", `${THEMES[design.theme].name} theme. ${design.theme === "glass" ? "Clear needs iOS 27.2 or newer. " : ""}Select a block to change it, or drag it to move it.`), options, ...start);
    } else {
      const it = design.items[selected];
      const block = BLOCKS[it.block];
      const o = api.optionsOf(it);
      if (block.sizes.length > 1) options.append(group_("Size", "seg", block.sizes.map(([w, h]) => {
        const b = pressed(button(`${w}×${h}`, { id: `size-${w}-${h}`, disabled: !room(w, h, it, selected) }, () => resize(selected, w, h)), w === it.w && h === it.h);
        b.setAttribute("aria-label", `${w} columns by ${h} rows`);
        return b;
      })));
      for (const [key, option] of Object.entries(block.options ?? {})) {
        const set = (value) => setOption(key, value, option.value);
        if (option.kind === "metric") options.append(field(NAMES[key], picker(`o-${key}`, o[key], option.list.map((id) => [id, METRICS[id].name]), set)));
        else if (option.kind === "range") options.append(field(NAMES[key], picker(`o-${key}`, o[key], option.list.map((n) => [n, api.rangeName(n)]), set)));
        else if (option.kind === "choice") options.append(field(NAMES[key], picker(`o-${key}`, o[key], option.list.map((v) => [v, v]), set)));
        else {
          const standard = option.value ?? METRICS[o.metric].goal;
          const unit = option.unit ?? { duration: "minutes" }[METRICS[o.metric].unit] ?? METRICS[o.metric].unit;
          const input = Object.assign(document.createElement("input"), { id: `o-${key}`, type: "number", min: 1, step: "any", inputMode: "decimal", value: o[key] ?? standard });
          input.onchange = () => setOption(key, Number(input.value) > 0 ? Number(input.value) : undefined, standard);
          options.append(field(unit ? `${NAMES[key]} (${unit})` : NAMES[key], input));
        }
      }
      if (it.block !== "rings" && it.block !== "table" && it.block !== "changes" && it.block !== "updated") {
        const standard = api.hueOf({ ...it, options: { ...it.options, color: undefined } });
        options.append(group_("Color", "swatches", Object.entries(HUES).map(([id, [light, darkHex]]) => {
          const swatch = pressed(button("", { id: `hue-${id}` }, () => setOption("color", id, standard)), api.hueOf(it) === id);
          swatch.style.background = scheme(design.theme) === "dark" ? darkHex : light;
          swatch.setAttribute("aria-label", id);
          return swatch;
        })));
      }
      const actions = Object.assign(document.createElement("div"), { className: "row" });
      const more = button("Duplicate", { id: "duplicate" }, () => {
        const place = room(it.w, it.h, it);
        if (!place) return say("No room for a copy.");
        change(() => design.items.push({ ...copy(it), ...place }));
        selected = design.items.length - 1;
        draw();
      });
      actions.append(more, button("Remove", { id: "remove" }, () => remove(selected)), button("Done", { id: "done" }, () => { selected = null; draw(); }));
      panel.replaceChildren(heading(block.name, block.about), options, actions);
    }
    if (focus) $(focus)?.focus();
  }

  /** One block on its own, at its natural size. */
  function blockPreview(item, size) {
    const widget = api.drawDesign({ name: "", size: "large", theme: "auto", items: [] }, d);
    const box = widget.addStack();
    box.size = size;
    api.drawBlock(box, item, d);
    return renderWidget(box, look);
  }

  /** So "vo2" finds "VO₂". */
  const plainText = (string) => string.normalize("NFKD").toLowerCase();

  let libraryKey = "";
  function drawLibrary() {
    const query = plainText($("search").value.trim());
    const key = JSON.stringify([tab, group, query, look, d === sample, tab === "Designs" && saved()]);
    $("tab").replaceChildren(...["Blocks", "Designs"].map((name) => pressed(button(name, { id: `tab-${name}` }, () => { tab = name; draw(); }), tab === name)));
    $("search").hidden = $("groups").hidden = tab !== "Blocks";
    $("groups").style.display = tab === "Blocks" ? "" : "none";
    if (key === libraryKey) return;
    libraryKey = key;
    const cards = $("cards");
    cards.replaceChildren();
    const card = (name, about, width, height, element, theme, onclick) => {
      const el = Object.assign(document.createElement("button"), { type: "button", className: "card", onclick });
      const thumb = Object.assign(document.createElement("span"), { className: "thumb" });
      const holder = document.createElement("div");
      thumb.append(holder);
      el.append(thumb, name, Object.assign(document.createElement("small"), { textContent: about }));
      cards.append(el);
      if (theme) thumb.style.background = "var(--stage)";
      else thumb.style.background = look === "dark" ? "#191919" : "#fff";
      if (!theme) thumb.style.border = "1px solid var(--line)";
      mount(holder, element, width, height, Math.min(1, (thumb.clientWidth - 16) / width, 90 / height), theme);
      if (!theme) element.style.borderRadius = "14px";
      return el;
    };

if (tab === "Blocks") {
      const groups = ["All", ...new Set(Object.values(BLOCKS).map((b) => b.group))];
      $("groups").replaceChildren(...groups.map((name) => pressed(button(name, { id: `group-${name.replace(" ", "-")}` }, () => { group = name; draw(); }), group === name)));
      for (const b of $("groups").children) b.style.cssText = b.ariaPressed === "true" || b.getAttribute("aria-pressed") === "true" ? "background:var(--ink);color:var(--on)" : "";
      const words = (block) => `${block.name} ${block.about} ${block.group} ${(block.options?.metric?.list ?? []).map((id) => METRICS[id].name).join(" ")}`;
      const found = Object.entries(BLOCKS).filter(([, b]) => (group === "All" || b.group === group) && plainText(words(b)).includes(query));
      for (const [id, block] of found) {
        const [w, h] = block.sizes.find((s) => s.join() === "2,2") ?? block.sizes[0];
        const metric = block.options?.metric;
        const match = query && metric?.list.find((m) => plainText(METRICS[m].name).includes(query));
        const item = { block: id, w, h, x: 0, y: 0, ...(match && match !== metric.value && { options: { metric: match } }) };
        const size = api.areaSize("large", { w, h });
        card(block.name, block.about, size.width, size.height, blockPreview(item, size), null, () => {
          add(id);
          if (item.options && selected !== null && design.items[selected].block === id) setOption("metric", match);
        });
      }
      if (!found.length) cards.append(Object.assign(document.createElement("p"), { className: "soft wide", textContent: "Nothing matches. Try sleep, HRV, water or trend." }));
    } else {
      const show = (preset, mine) => {
        const [width, height] = api.widgetSize(preset.size);
        const el = card(preset.name, `${preset.size[0].toUpperCase()}${preset.size.slice(1)}, ${preset.items.length} ${preset.items.length === 1 ? "block" : "blocks"}`, width, height, renderWidget(api.drawDesign(copy(preset), d), scheme(preset.theme)), preset.theme, () => open(preset));
        el.classList.toggle("wide", false);
        if (!mine) return;
        const box = document.createElement("div");
        el.replaceWith(box);
        box.append(el, button("Delete", { style: "margin-top:6px" }, () => {
          memory.write("fitget.saved", saved().filter((s) => !(s.name === preset.name && s.size === preset.size)));
          drawLibrary();
        }));
      };
      const mine = saved();
      const title = (words) => cards.append(Object.assign(document.createElement("h2"), { className: "wide", textContent: words }));
      if (mine.length) { title("Saved in this browser"); mine.forEach((s) => show(s, true)); }
      title("Ready-made");
      PRESETS.forEach((p) => show(p, false));
      cards.append(button("Start empty", { className: "wide" }, () => open({ name: "My widget", size: design.size, theme: "auto", items: [] })));
    }
  }

  function draw() {
    $("name").value = design.name;
    $("size").replaceChildren(...Object.keys(SIZES).map((size) => pressed(button(size[0].toUpperCase() + size.slice(1), { id: `widget-${size}` }, () => setSize(size)), design.size === size)));
    $("undo").disabled = !past.length;
    $("redo").disabled = !future.length;
    $("send").disabled = $("save").disabled = !design.items.length;
    $("dataNote").textContent = d === sample ? "Previews use a made-up year of data." : "Previews use your data, kept in this tab only.";
    $("data").textContent = d === sample ? "Use my data" : "Change data";
    drawCanvas();
    drawInspector();
    drawLibrary();
  }

  // ---------- Header and dialogs ----------

  $("undo").innerHTML = ui("undo");
  $("redo").innerHTML = ui("redo");
  for (const close of document.querySelectorAll("[data-close]")) {
    close.innerHTML = ui("close");
    close.onclick = () => close.closest("dialog").close();
  }
  $("undo").onclick = () => step(past, future);
  $("redo").onclick = () => step(future, past);
  $("search").oninput = drawLibrary;
  $("name").onchange = () => { change(() => { design.name = $("name").value.trim() || "My widget"; }); draw(); };

  function save() {
    const same = (s) => s.size === design.size && s.name.toLowerCase() === design.name.toLowerCase();
    memory.write("fitget.saved", [...saved().filter((s) => !same(s)), design]);
    drawLibrary();
  }
  $("save").onclick = () => { save(); say(`Saved. Find "${design.name}" under Designs.`); };

  const base64 = (string) => btoa(String.fromCharCode(...new TextEncoder().encode(string))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
  const designLink = () => `scriptable:///run/fitget?design=${base64(JSON.stringify(api.packDesign(design)))}`;
  const script = () => fitgetEngine.toString().split("//<fitget.js>\n")[1].split("\n//</fitget.js>")[0];

  // npm start serves this page and writes sent designs into Scriptable's iCloud folder. Opened any other way, Send shows a QR code.
  const sendThroughICloud = () => fetch("/design", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(design) })
    .then((r) => r.ok, () => false);
  fetch("/status").then((r) => r.json()).then(({ icloud }) => { $("signIn").hidden = !icloud; }, () => {});

  $("send").onclick = async () => {
    save();
    if (await sendThroughICloud()) {
      $("sentTitle").textContent = `"${design.name}" is on its way to your iPhone`;
      $("sentWidget").textContent = `Touch and hold your Home Screen, tap Edit, then Add Widget. Choose Scriptable, the ${design.size} size, and Add Widget. Touch and hold the new widget, choose Edit Widget, and set Script to fitget.`;
      return $("sentDialog").showModal();
    }
    const link = designLink();
    const code = qrcode(0, "L");
    code.addData(link);
    code.make();
    const count = code.getModuleCount();
    const canvas = $("qr");
    canvas.width = canvas.height = (count + 4) * 6;
    const pen = canvas.getContext("2d");
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.fillStyle = "#000";
    for (let y = 0; y < count; y++) for (let x = 0; x < count; x++) if (code.isDark(y, x)) pen.fillRect((x + 2) * 6, (y + 2) * 6, 6, 6);
    $("sendTitle").textContent = `Send "${design.name}" to your iPhone`;
    $("widgetStep").textContent = `Add a ${design.size} Scriptable widget, touch and hold it, choose Edit Widget, set Script to fitget and type ${design.name} as the Parameter.`;
    $("openLink").href = link;
    $("openLink").hidden = !/iPhone/.test(navigator.userAgent);
    $("copied").textContent = "";
    $("sendDialog").showModal();
  };
  const copyText = async (string, done) => {
    try { await navigator.clipboard.writeText(string); $("copied").textContent = done; } catch { $("copied").textContent = "Your browser blocked copying. Click the page and try again."; }
  };
  $("copyScript").onclick = () => copyText(script(), "Script copied. If your devices share a clipboard, paste it on your iPhone now.");
  $("copyLink").onclick = () => copyText(designLink(), "Link copied.");

  $("data").onclick = () => { $("paste").value = $("pasteError").textContent = ""; $("useSample").hidden = d === sample; $("dataDialog").showModal(); };
  $("useSample").onclick = () => { d = sample; $("dataDialog").close(); draw(); };
  $("useData").onclick = () => {
    try {
      const { fitgetHistory, history } = JSON.parse($("paste").value);
      if (fitgetHistory !== 1) throw new Error();
      const mine = new HealthData(history, today);
      for (const id of Object.keys(METRICS)) mine.now(id);
      d = mine;
    } catch {
      $("pasteError").textContent = "That isn't fitget data, or part of it is missing. Copy it again on your iPhone.";
      return;
    }
    $("paste").value = "";
    libraryKey = "";
    $("dataDialog").close();
    draw();
  };

  addEventListener("keydown", (event) => {
    if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z" || /INPUT|TEXTAREA/.test(event.target.tagName)) return;
    event.preventDefault();
    event.shiftKey ? step(future, past) : step(past, future);
  });
  let width = innerWidth;
  addEventListener("resize", () => { if (innerWidth !== width) { width = innerWidth; libraryKey = ""; } drawCanvas(); });

  draw();
})();
