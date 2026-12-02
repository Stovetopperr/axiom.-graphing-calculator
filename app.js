"use strict";

/* ---------- expression parsing (safe, no eval) ---------- */

const colors = ["#ed515c", "#b75c6d", "#ff947d", "#c08bba", "#e3ac6c"];

function compile(expression, a, degrees) {
  let source = expression
    .toLowerCase()
    .replace(/−/g, "-")
    .replace(/π/g, "pi")
    .replace(/²/g, "^2")
    .replace(/×/g, "*")
    .replace(/÷/g, "/");
  if (source.includes("=")) {
    const [left, right] = source.split("=");
    if (left.trim() !== "y") throw new Error("Start with y =");
    source = right;
  }
  const tokens = source.match(/(?:\d*\.?\d+)|(?:[a-z]+)|[()+\-*/^]/g) || [];
  if (tokens.join("") !== source.replace(/\s/g, "")) throw new Error("Check your expression");

  return function (x) {
    let p = 0;
    function sum() {
      let n = product();
      while (tokens[p] === "+" || tokens[p] === "-") {
        const op = tokens[p++];
        const b = product();
        n = op === "+" ? n + b : n - b;
      }
      return n;
    }
    function product() {
      let n = unary();
      while (p < tokens.length && tokens[p] !== ")" && tokens[p] !== "+" && tokens[p] !== "-") {
        const op = tokens[p];
        if (op === "*" || op === "/") p++;
        const b = unary();
        n = op === "/" ? n / b : n * b;
      }
      return n;
    }
    function unary() {
      if (tokens[p] === "-") { p++; return -unary(); }
      if (tokens[p] === "+") { p++; return unary(); }
      return power();
    }
    function power() {
      const n = atom();
      if (tokens[p] === "^") { p++; return Math.pow(n, unary()); }
      return n;
    }
    function atom() {
      const t = tokens[p++];
      if (!t) throw new Error("Complete your expression");
      if (t === "(") {
        const n = sum();
        if (tokens[p++] !== ")") throw new Error("Missing closing parenthesis");
        return n;
      }
      if (t === "x") return x;
      if (t === "a") return a;
      if (t === "pi") return Math.PI;
      if (t === "e") return Math.E;
      if (/^\d*\.?\d+$/.test(t)) return Number(t);
      if (["sin", "cos", "tan", "sqrt", "abs", "ln", "log", "exp"].includes(t)) {
        const arg = unary();
        const angle = degrees ? (arg * Math.PI) / 180 : arg;
        const fns = {
          sin: () => Math.sin(angle), cos: () => Math.cos(angle), tan: () => Math.tan(angle),
          sqrt: () => Math.sqrt(arg), abs: () => Math.abs(arg), ln: () => Math.log(arg),
          log: () => Math.log10(arg), exp: () => Math.exp(arg),
        };
        return fns[t]();
      }
      throw new Error("Unknown symbol: " + t);
    }
    const result = sum();
    if (p !== tokens.length) throw new Error("Check parentheses");
    return result;
  };
}

/* ---------- state ---------- */

const state = {
  expressions: [
    { id: 1, value: "y = a sin(x)", color: colors[0], visible: true },
    { id: 2, value: "y = 0.12x^2 \u2212 2", color: colors[1], visible: true },
    { id: 3, value: "y = cos(x) + 2", color: colors[2], visible: true },
  ],
  past: [], future: [],
  active: 1,
  a: 1.5,
  view: { x: 0, y: 0, scale: 64 },
  size: { width: 1000, height: 800 },
  grid: true, axes: true, degrees: false,
  settingsOpen: false, keyboardOpen: false, sidebarOpen: true,
  modal: null, copied: false,
  hover: null,
};
let dragState = null;

try {
  const data = window.location.hash.slice(1);
  if (data) {
    const parsed = JSON.parse(decodeURIComponent(data));
    if (Array.isArray(parsed.expressions) &&
        parsed.expressions.every((e) => typeof e.value === "string" && typeof e.id === "number")) {
      state.expressions = parsed.expressions;
      if (typeof parsed.a === "number") state.a = parsed.a;
    }
  }
} catch (e) { /* malformed share link -> fall back to the starter graph */ }

function snapshot() { return state.expressions.map((e) => ({ ...e })); }
function pushHistory(next) {
  state.past = [...state.past.slice(-49), snapshot()];
  state.future = [];
  state.expressions = next;
}
function undo() {
  if (!state.past.length) return;
  state.future = [snapshot(), ...state.future];
  state.expressions = state.past[state.past.length - 1];
  state.past = state.past.slice(0, -1);
}
function redo() {
  if (!state.future.length) return;
  state.past = [...state.past, snapshot()];
  state.expressions = state.future[0];
  state.future = state.future.slice(1);
}
/* Selecting a row only needs to move the `.selected` highlight and update
   state.active — it must NEVER rebuild the expression rows, or a click that
   focuses an input immediately destroys that same input (see bug below) and
   the field becomes impossible to type into. */
function selectExpression(id) {
  if (state.active === id) return;
  state.active = id;
  el.exprRows.querySelectorAll(".expression-row.selected").forEach((r) => r.classList.remove("selected"));
  const input = document.querySelector(`[data-input-id="${id}"]`);
  const row = input && input.closest(".expression-row");
  if (row) row.classList.add("selected");
}

function addExpression(focus = true) {
  const id = Date.now();
  pushHistory([...state.expressions, { id, value: "", visible: true, color: colors[state.expressions.length % colors.length] }]);
  state.active = id;
  render();
  if (focus) {
    const input = document.querySelector(`[data-input-id="${id}"]`);
    if (input) input.focus();
  }
}

/* ---------- DOM refs ---------- */

const el = {
  graph: document.getElementById("graph"),
  svg: document.getElementById("plot-svg"),
  sidebar: document.getElementById("sidebar"),
  exprRows: document.getElementById("expression-rows"),
  exprCount: document.getElementById("expr-count"),
  paramRowNumber: document.getElementById("param-row-number"),
  paramValue: document.getElementById("param-value"),
  paramSlider: document.getElementById("param-slider"),
  angleText: document.getElementById("angle-text"),
  mathKeyboard: document.getElementById("math-keyboard"),
  keyboardChevron: document.getElementById("keyboard-chevron"),
  reopenBtn: document.getElementById("reopen-btn"),
  settingsPanel: document.getElementById("settings-panel"),
  gridCheck: document.getElementById("grid-check"),
  axesCheck: document.getElementById("axes-check"),
  angleRad: document.getElementById("angle-rad"),
  angleDeg: document.getElementById("angle-deg"),
  undoBtn: document.getElementById("undo-btn"),
  redoBtn: document.getElementById("redo-btn"),
  modalBackdrop: document.getElementById("modal-backdrop"),
  modalContent: document.getElementById("modal-content"),
};

/* ---------- derived geometry + rendering ---------- */

function computePlots() {
  const { view, size, a, degrees } = state;
  const ox = size.width / 2 + view.x;
  const oy = size.height / 2 + view.y;
  const increment = 80 / view.scale;
  const magnitude = Math.pow(10, Math.floor(Math.log10(increment)));
  const step = [1, 2, 5, 10].find((n) => n * magnitude >= increment) * magnitude;
  const unit = step * view.scale;

  const xLines = [];
  const yLines = [];
  for (let px = (((ox % unit) + unit) % unit); px < size.width; px += unit)
    xLines.push({ pixel: px, value: (px - ox) / view.scale });
  for (let py = (((oy % unit) + unit) % unit); py < size.height; py += unit)
    yLines.push({ pixel: py, value: (oy - py) / view.scale });

  const plots = state.expressions.map((e) => {
    try {
      const fn = compile(e.value, a, degrees);
      fn(0.1);
      let path = "", lastY = null;
      for (let px = 0; px <= size.width; px += 2) {
        const py = oy - fn((px - ox) / view.scale) * view.scale;
        if (!Number.isFinite(py) || py < -size.height * 3 || py > size.height * 4) { lastY = null; continue; }
        path += (lastY === null || Math.abs(py - lastY) > size.height ? "M" : "L") + px + "," + py.toFixed(2) + " ";
        lastY = py;
      }
      return { ...e, path, error: "", fn };
    } catch (err) {
      return { ...e, path: "", error: e.value ? err.message : "", fn: null };
    }
  });
  return { ox, oy, unit, xLines, yLines, plots };
}

function svgEscape(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;"); }

function renderGraph() {
  const { size } = state;
  el.svg.setAttribute("width", size.width);
  el.svg.setAttribute("height", size.height);
  el.svg.classList.toggle("dragging", !!dragState);

  const { ox, oy, unit, xLines, yLines, plots } = computePlots();
  let s = "";
  s += `<defs><pattern id="small-grid" width="${unit / 5}" height="${unit / 5}" patternUnits="userSpaceOnUse" x="${ox}" y="${oy}">`;
  s += `<path d="M ${unit / 5} 0 L 0 0 0 ${unit / 5}" fill="none" stroke="#1a1c20" stroke-width="1"/></pattern></defs>`;
  s += `<rect width="100%" height="100%" fill="#101114"/>`;

  if (state.grid) {
    s += `<rect width="100%" height="100%" fill="url(#small-grid)"/>`;
    for (const { pixel } of xLines) s += `<line x1="${pixel}" x2="${pixel}" y1="0" y2="${size.height}" stroke="#2b2d32" stroke-width="1"/>`;
    for (const { pixel } of yLines) s += `<line y1="${pixel}" y2="${pixel}" x1="0" x2="${size.width}" stroke="#2b2d32" stroke-width="1"/>`;
  }
  if (state.axes) {
    s += `<line x1="${ox}" x2="${ox}" y1="0" y2="${size.height}" stroke="#777a83" stroke-width="1.2"/>`;
    s += `<line y1="${oy}" y2="${oy}" x1="0" x2="${size.width}" stroke="#777a83" stroke-width="1.2"/>`;
    for (const { pixel, value } of xLines) {
      if (Math.abs(value) <= 0.01) continue;
      const y = Math.max(18, Math.min(size.height - 12, oy + 23));
      s += `<text x="${pixel}" y="${y}" text-anchor="middle" fill="#8b8d96" font-family="Inter, sans-serif" font-size="11">${Number(value.toFixed(2))}</text>`;
    }
    for (const { pixel, value } of yLines) {
      if (Math.abs(value) <= 0.01) continue;
      const x = Math.max(20, Math.min(size.width - 12, ox - 12));
      s += `<text x="${x}" y="${pixel + 4}" text-anchor="end" fill="#8b8d96" font-family="Inter, sans-serif" font-size="11">${Number(value.toFixed(2))}</text>`;
    }
    s += `<text x="${ox - 12}" y="${oy + 23}" text-anchor="end" fill="#8b8d96" font-family="Inter, sans-serif" font-size="11">0</text>`;
    s += `<text x="${size.width - 18}" y="${Math.max(20, Math.min(size.height - 10, oy - 12))}" fill="#a3a4ab" font-family="Georgia" font-style="italic" font-size="15">x</text>`;
    s += `<text x="${Math.max(12, Math.min(size.width - 20, ox + 12))}" y="21" fill="#a3a4ab" font-family="Georgia" font-style="italic" font-size="15">y</text>`;
  }
  for (const pl of plots) {
    if (!pl.visible) continue;
    s += `<path d="${pl.path}" fill="none" stroke="${pl.color}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  if (state.hover) {
    const hx = ox + state.hover.x * state.view.scale;
    const hy = oy - state.hover.y * state.view.scale;
    s += `<g><circle cx="${hx}" cy="${hy}" r="5" fill="${state.hover.color}" stroke="#101114" stroke-width="2"/>`;
    const bx = Math.min(size.width - 150, hx + 12);
    const by = Math.max(8, hy - 38);
    s += `<rect x="${bx}" y="${by}" width="136" height="29" rx="5" fill="#292b31"/>`;
    s += `<text x="${Math.min(size.width - 140, hx + 22)}" y="${Math.max(27, hy - 19)}" fill="#eee" font-size="12" font-family="monospace">(${state.hover.x.toFixed(2)}, ${state.hover.y.toFixed(2)})</text></g>`;
  }
  el.svg.innerHTML = s;
  return { ox, oy, plots };
}
let lastGeometry = null;

function renderExpressions() {
  el.exprCount.textContent = state.expressions.length;
  el.paramRowNumber.textContent = state.expressions.length + 1;
  el.exprRows.innerHTML = "";
  state.expressions.forEach((entry, index) => {
    const geom = lastGeometry && lastGeometry.plots.find((p) => p.id === entry.id);
    const row = document.createElement("div");
    row.className = "expression-row" + (state.active === entry.id ? " selected" : "");
    row.innerHTML = `
      <div class="expression-gutter">
        <span class="row-number">${index + 1}</span>
        <button class="color-toggle ${entry.visible ? "" : "off"}" style="--plot-color:${entry.color}"
                aria-label="${entry.visible ? "Hide" : "Show"} expression ${index + 1}">
          <svg width="19" height="15" viewBox="0 0 19 15"><path d="M1 11C5 11 4 3 9 3s4 8 9 8" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>
        </button>
      </div>
      <div class="expression-content">
        <input aria-label="Expression ${index + 1}" data-input-id="${entry.id}" value="${svgEscape(entry.value)}"
               placeholder="Type an expression\u2026" spellcheck="false" />
        ${geom && geom.error ? `<span class="expression-error">${svgEscape(geom.error)}</span>` : ""}
      </div>
      <button class="delete-expression" title="Delete expression" aria-label="Delete expression ${index + 1}">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="m6 6 12 12M6 18 18 6"/></svg>
      </button>`;
    row.addEventListener("click", () => { selectExpression(entry.id); });
    row.querySelector(".color-toggle").addEventListener("click", (ev) => {
      ev.stopPropagation();
      pushHistory(state.expressions.map((e) => e.id === entry.id ? { ...e, visible: !e.visible } : e));
      render();
    });
    const input = row.querySelector("input");
    input.addEventListener("focus", () => { selectExpression(entry.id); });
    input.addEventListener("input", (ev) => {
      state.expressions = state.expressions.map((e) => e.id === entry.id ? { ...e, value: ev.target.value } : e);
      renderGraphAndErrorsOnly();
    });
    input.addEventListener("change", (ev) => {
      pushHistory(state.expressions.map((e) => e.id === entry.id ? { ...e, value: ev.target.value } : e));
      el.undoBtn.disabled = !state.past.length;
      el.redoBtn.disabled = !state.future.length;
    });
    input.addEventListener("keydown", (ev) => { if (ev.key === "Enter") addExpression(); });
    row.querySelector(".delete-expression").addEventListener("click", (ev) => {
      ev.stopPropagation();
      pushHistory(state.expressions.filter((e) => e.id !== entry.id));
      render();
    });
    el.exprRows.appendChild(row);
  });
}

/* Cheap path for keystroke-by-keystroke typing: redraw the graph & error text
   without rebuilding the whole sidebar (which would steal input focus). */
function renderGraphAndErrorsOnly() {
  lastGeometry = renderGraph();
  state.expressions.forEach((entry, index) => {
    const input = document.querySelector(`[data-input-id="${entry.id}"]`);
    if (!input) return;
    const row = input.closest(".expression-row");
    const geom = lastGeometry.plots.find((p) => p.id === entry.id);
    let errSpan = row.querySelector(".expression-error");
    if (geom && geom.error) {
      if (!errSpan) {
        errSpan = document.createElement("span");
        errSpan.className = "expression-error";
        row.querySelector(".expression-content").appendChild(errSpan);
      }
      errSpan.textContent = geom.error;
    } else if (errSpan) {
      errSpan.remove();
    }
  });
}

function renderChrome() {
  el.undoBtn.disabled = !state.past.length;
  el.redoBtn.disabled = !state.future.length;
  el.sidebar.classList.toggle("collapsed", !state.sidebarOpen);
  el.reopenBtn.hidden = state.sidebarOpen;
  el.paramValue.textContent = state.a.toFixed(1);
  el.paramSlider.value = state.a;
  el.angleText.textContent = state.degrees ? "Degrees" : "Radians";
  el.mathKeyboard.hidden = !state.keyboardOpen;
  el.keyboardChevron.style.transform = state.keyboardOpen ? "rotate(90deg)" : "rotate(-90deg)";
  el.settingsPanel.hidden = !state.settingsOpen;
  document.getElementById("settings-toggle").classList.toggle("is-active", state.settingsOpen);
  el.gridCheck.checked = state.grid;
  el.axesCheck.checked = state.axes;
  el.angleRad.classList.toggle("chosen", !state.degrees);
  el.angleDeg.classList.toggle("chosen", state.degrees);
  renderModal();
}

function render() {
  lastGeometry = renderGraph();
  renderExpressions();
  renderChrome();
}

/* ---------- modal ---------- */

function shareUrl() {
  return window.location.href.split("#")[0] + "#" + encodeURIComponent(JSON.stringify({ expressions: state.expressions, a: state.a }));
}

function renderModal() {
  el.modalBackdrop.hidden = !state.modal;
  if (!state.modal) return;
  if (state.modal === "share") {
    el.modalContent.innerHTML = `
      <div class="modal-eyebrow">A GOOD IDEA IS WORTH SHARING</div>
      <h1>Share your graph.</h1>
      <p>Your expressions and slider value, all in one link.</p>
      <div class="share-input">
        <input readonly value="${svgEscape(shareUrl())}" aria-label="Graph link" id="share-link-input"/>
        <button id="copy-link-btn">${state.copied ? "Copied" : "Copy link"}</button>
      </div>
      <button class="export-button" id="download-svg-btn">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/></svg>
        Download graph as SVG
      </button>`;
    document.getElementById("copy-link-btn").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(shareUrl()); state.copied = true; }
      catch (e) { state.copied = false; }
      renderModal();
    });
    document.getElementById("download-svg-btn").addEventListener("click", downloadSvg);
  } else {
    el.modalContent.innerHTML = `
      <div class="modal-eyebrow">ROOM TO EXPLORE</div>
      <h1>Meet your graph.</h1>
      <p>Add an expression like <code>y = sin(x)</code>, <code>y = x^2</code>, or <code>y = a cos(x)</code> to get started.</p>
      <ul class="help-list">
        <li><strong>Make it move</strong><span>Adjust the a slider to explore your curves.</span></li>
        <li><strong>Find a new perspective</strong><span>Drag the canvas to pan. Scroll to zoom.</span></li>
        <li><strong>Look a little closer</strong><span>Hover over a curve to see its coordinates.</span></li>
        <li><strong>Keep exploring</strong><span>Use sin, cos, tan, sqrt, abs, ln, log, and pi.</span></li>
      </ul>`;
  }
}

function downloadSvg() {
  const data = new XMLSerializer().serializeToString(el.svg);
  const url = URL.createObjectURL(new Blob([data], { type: "image/svg+xml" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "untitled-graph.svg";
  link.click();
  URL.revokeObjectURL(url);
}

/* ---------- static event wiring ---------- */

document.getElementById("add-expr-top").addEventListener("click", () => addExpression());
document.getElementById("add-expr-bottom").addEventListener("click", () => addExpression());
el.undoBtn.addEventListener("click", () => { undo(); render(); });
el.redoBtn.addEventListener("click", () => { redo(); render(); });
document.getElementById("collapse-btn").addEventListener("click", () => { state.sidebarOpen = false; render(); });
el.reopenBtn.addEventListener("click", () => { state.sidebarOpen = true; render(); });

el.paramSlider.addEventListener("input", (ev) => { state.a = Number(ev.target.value); renderGraphAndErrorsOnly(); el.paramValue.textContent = state.a.toFixed(1); });

document.getElementById("keyboard-toggle").addEventListener("click", () => { state.keyboardOpen = !state.keyboardOpen; render(); });

const keyboardKeys = ["x", "y", "a", "^2", "^", "(", ")", "sin(", "cos(", "tan(", "7", "8", "9", "/", "sqrt(",
  "4", "5", "6", "*", "pi", "1", "2", "3", "-", "\u232b", "0", ".", "=", "+", "abs("];
keyboardKeys.forEach((key) => {
  const btn = document.createElement("button");
  btn.textContent = key;
  btn.addEventListener("click", () => insertAtActive(key));
  el.mathKeyboard.appendChild(btn);
});
function insertAtActive(text) {
  const entry = state.expressions.find((e) => e.id === state.active);
  if (!entry) { addExpression(); return; }
  const input = document.querySelector(`[data-input-id="${state.active}"]`);
  const start = input ? input.selectionStart : entry.value.length;
  const end = input ? input.selectionEnd : start;
  const value = text === "\u232b"
    ? entry.value.slice(0, Math.max(0, start - 1)) + entry.value.slice(end)
    : entry.value.slice(0, start) + text + entry.value.slice(end);
  pushHistory(state.expressions.map((e) => e.id === state.active ? { ...e, value } : e));
  render();
  const newInput = document.querySelector(`[data-input-id="${state.active}"]`);
  if (newInput) {
    newInput.focus();
    const pos = text === "\u232b" ? Math.max(0, start - 1) : start + text.length;
    newInput.setSelectionRange(pos, pos);
  }
}

document.getElementById("settings-toggle").addEventListener("click", () => { state.settingsOpen = !state.settingsOpen; render(); });
document.getElementById("settings-close").addEventListener("click", () => { state.settingsOpen = false; render(); });
el.gridCheck.addEventListener("change", (ev) => { state.grid = ev.target.checked; render(); });
el.axesCheck.addEventListener("change", (ev) => { state.axes = ev.target.checked; render(); });
el.angleRad.addEventListener("click", () => { state.degrees = false; render(); });
el.angleDeg.addEventListener("click", () => { state.degrees = true; render(); });

function zoom(factor) {
  state.view.scale = Math.min(600, Math.max(12, state.view.scale * factor));
  render();
}
document.getElementById("zoom-in").addEventListener("click", () => zoom(1.25));
document.getElementById("zoom-out").addEventListener("click", () => zoom(0.8));
document.getElementById("reset-view").addEventListener("click", () => { state.view = { x: 0, y: 0, scale: 64 }; render(); });

document.getElementById("share-open").addEventListener("click", () => { state.modal = "share"; state.copied = false; render(); });
document.getElementById("help-open").addEventListener("click", () => { state.modal = "help"; render(); });
document.getElementById("modal-close").addEventListener("click", () => { state.modal = null; render(); });
el.modalBackdrop.addEventListener("click", (ev) => { if (ev.target === el.modalBackdrop) { state.modal = null; render(); } });
document.getElementById("modal-box").addEventListener("click", (ev) => ev.stopPropagation());

/* ---------- svg pan / zoom / hover ---------- */

el.svg.addEventListener("wheel", (ev) => { ev.preventDefault(); zoom(ev.deltaY < 0 ? 1.08 : 1 / 1.08); }, { passive: false });

el.svg.addEventListener("pointerdown", (ev) => {
  if (ev.button !== 0) return;
  dragState = { x: ev.clientX, y: ev.clientY, view: { ...state.view } };
  el.svg.setPointerCapture(ev.pointerId);
  state.hover = null;
});
el.svg.addEventListener("pointermove", (ev) => {
  if (dragState) {
    state.view = { ...dragState.view, x: dragState.view.x + ev.clientX - dragState.x, y: dragState.view.y + ev.clientY - dragState.y };
    renderGraphAndErrorsOnly();
    return;
  }
  const bounds = el.svg.getBoundingClientRect();
  const px = ev.clientX - bounds.left;
  const py = ev.clientY - bounds.top;
  const { ox, oy, plots } = lastGeometry || computePlots();
  const x = (px - ox) / state.view.scale;
  let nearest = null;
  for (const p of plots) {
    if (!p.visible || !p.fn) continue;
    let y;
    try { y = p.fn(x); } catch (e) { continue; }
    if (Math.abs(oy - y * state.view.scale - py) < 14) { nearest = { x, y, color: p.color }; break; }
  }
  state.hover = nearest;
  renderGraphAndErrorsOnly();
});
el.svg.addEventListener("pointerup", () => { dragState = null; });
el.svg.addEventListener("pointercancel", () => { dragState = null; });
el.svg.addEventListener("pointerleave", () => { state.hover = null; renderGraphAndErrorsOnly(); });

/* ---------- sizing ---------- */

const resizeObserver = new ResizeObserver(([entry]) => {
  state.size = { width: entry.contentRect.width, height: entry.contentRect.height };
  render();
});
resizeObserver.observe(el.graph);

/* ---------- initial paint ---------- */

render();
