import { useEffect, useRef, useState } from "react";

type Expression = { id: number; value: string; color: string; visible: boolean };
type View = { x: number; y: number; scale: number };
const colors = ["#ed515c", "#b75c6d", "#ff947d", "#c08bba", "#e3ac6c"];
const initial: Expression[] = [
  { id: 1, value: "y = a sin(x)", color: colors[0], visible: true },
  { id: 2, value: "y = 0.12x^2 − 2", color: colors[1], visible: true },
  { id: 3, value: "y = cos(x) + 2", color: colors[2], visible: true },
];

function Icon({
  name,
  size = 20,
  ...props
}: { name: string; size?: number } & React.SVGProps<SVGSVGElement>) {
  const paths: Record<string, React.ReactNode> = {
    plus: <path d="M12 5v14M5 12h14" />,
    minus: <path d="M5 12h14" />,
    undo: (
      <>
        <path d="m8 4-5 5 5 5M3 9h10a7 7 0 0 1 7 7v3" />
      </>
    ),
    redo: (
      <>
        <path d="m16 4 5 5-5 5m5-5H11a7 7 0 0 0-7 7v3" />
      </>
    ),
    chevron: <path d="m9 5 7 7-7 7" />,
    close: <path d="m6 6 12 12M6 18 18 6" />,
    home: (
      <>
        <path d="m3 10 9-7 9 7v10H3Z" />
        <path d="M9 20v-8h6v8" />
      </>
    ),
    settings: (
      <>
        <path d="M4 7h16M4 17h16" />
        <circle cx="9" cy="7" r="3" fill="currentColor" stroke="none" />
        <circle cx="15" cy="17" r="3" fill="currentColor" stroke="none" />
      </>
    ),
    share: (
      <>
        <path d="M12 16V3m-5 5 5-5 5 5M5 14v7h14v-7" />
      </>
    ),
    keyboard: (
      <>
        <rect x="2" y="5" width="20" height="14" rx="2" />
        <path d="M5 9h1m3 0h1m3 0h1m3 0h1M5 12h1m3 0h1m3 0h1m3 0h1M7 16h10" />
      </>
    ),
    help: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M9.5 9a2.5 2.5 0 1 1 4 2c-1.5 1-1.5 1-1.5 3m0 2v1" />
      </>
    ),
    menu: <path d="M4 6h16M4 12h16M4 18h16" />,
    download: (
      <>
        <path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5" />
      </>
    ),
    check: <path d="m5 12 4 4L19 6" />,
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {paths[name]}
    </svg>
  );
}

// A small arithmetic parser keeps user-entered expressions out of JavaScript evaluation.
function compile(expression: string, a: number, degrees: boolean) {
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
  return (x: number) => {
    let p = 0;
    const sum = (): number => {
      let n = product();
      while (tokens[p] === "+" || tokens[p] === "-") {
        const op = tokens[p++];
        const b = product();
        n = op === "+" ? n + b : n - b;
      }
      return n;
    };
    const product = (): number => {
      let n = unary();
      while (p < tokens.length && tokens[p] !== ")" && tokens[p] !== "+" && tokens[p] !== "-") {
        const op = tokens[p];
        if (op === "*" || op === "/") p++;
        const b = unary();
        n = op === "/" ? n / b : n * b;
      }
      return n;
    };
    const unary = (): number => {
      if (tokens[p] === "-") {
        p++;
        return -unary();
      }
      if (tokens[p] === "+") {
        p++;
        return unary();
      }
      return power();
    };
    const power = (): number => {
      const n = atom();
      if (tokens[p] === "^") {
        p++;
        return n ** unary();
      }
      return n;
    };
    const atom = (): number => {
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
        return {
          sin: () => Math.sin(angle),
          cos: () => Math.cos(angle),
          tan: () => Math.tan(angle),
          sqrt: () => Math.sqrt(arg),
          abs: () => Math.abs(arg),
          ln: () => Math.log(arg),
          log: () => Math.log10(arg),
          exp: () => Math.exp(arg),
        }[t]!();
      }
      throw new Error(`Unknown symbol: ${t}`);
    };
    const result = sum();
    if (p !== tokens.length) throw new Error("Check parentheses");
    return result;
  };
}

export default function App() {
  const [expressions, setExpressions] = useState<Expression[]>(initial);
  const [past, setPast] = useState<Expression[][]>([]);
  const [future, setFuture] = useState<Expression[][]>([]);
  const [active, setActive] = useState(1);
  const [a, setA] = useState(1.5);
  const [view, setView] = useState<View>({ x: 0, y: 0, scale: 64 });
  const [size, setSize] = useState({ width: 1000, height: 800 });
  const [grid, setGrid] = useState(true);
  const [axes, setAxes] = useState(true);
  const [degrees, setDegrees] = useState(false);
  const [settings, setSettings] = useState(false);
  const [keyboard, setKeyboard] = useState(false);
  const [sidebar, setSidebar] = useState(true);
  const [modal, setModal] = useState<"share" | "help" | null>(null);
  const [copied, setCopied] = useState(false);
  const [hover, setHover] = useState<{ x: number; y: number; color: string } | null>(null);
  const graph = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; view: View } | null>(null);
  const inputs = useRef<Record<number, HTMLInputElement | null>>({});

  useEffect(() => {
    if (!graph.current) return;
    const observer = new ResizeObserver(([entry]) =>
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height }),
    );
    observer.observe(graph.current);
    try {
      const data = window.location.hash.slice(1);
      if (data) {
        const parsed = JSON.parse(decodeURIComponent(data));
        if (
          Array.isArray(parsed.expressions) &&
          parsed.expressions.every(
            (e: Expression) => typeof e.value === "string" && typeof e.id === "number",
          )
        ) {
          setExpressions(parsed.expressions);
          if (typeof parsed.a === "number") setA(parsed.a);
        }
      }
    } catch {
      /* A malformed shared link falls back to the starter graph. */
    }
    return () => observer.disconnect();
  }, []);

  function update(next: Expression[]) {
    setPast((p) => [...p.slice(-49), expressions]);
    setFuture([]);
    setExpressions(next);
  }
  function undo() {
    if (!past.length) return;
    setFuture((f) => [expressions, ...f]);
    setExpressions(past[past.length - 1]);
    setPast((p) => p.slice(0, -1));
  }
  function redo() {
    if (!future.length) return;
    setPast((p) => [...p, expressions]);
    setExpressions(future[0]);
    setFuture((f) => f.slice(1));
  }
  function add() {
    const id = Date.now();
    update([
      ...expressions,
      { id, value: "", visible: true, color: colors[expressions.length % colors.length] },
    ]);
    setActive(id);
    setTimeout(() => inputs.current[id]?.focus(), 0);
  }
  const ox = size.width / 2 + view.x;
  const oy = size.height / 2 + view.y;
  const increment = 80 / view.scale;
  const magnitude = 10 ** Math.floor(Math.log10(increment));
  const step = [1, 2, 5, 10].find((n) => n * magnitude >= increment)! * magnitude;
  const unit = step * view.scale;
  const xLines: { pixel: number; value: number }[] = [];
  const yLines: { pixel: number; value: number }[] = [];
  for (let pixel = ((ox % unit) + unit) % unit; pixel < size.width; pixel += unit)
    xLines.push({ pixel, value: (pixel - ox) / view.scale });
  for (let pixel = ((oy % unit) + unit) % unit; pixel < size.height; pixel += unit)
    yLines.push({ pixel, value: (oy - pixel) / view.scale });
  const plots = expressions.map((e) => {
    try {
      const fn = compile(e.value, a, degrees);
      fn(0.1);
      let path = "",
        lastY: number | null = null;
      for (let px = 0; px <= size.width; px += 2) {
        const py = oy - fn((px - ox) / view.scale) * view.scale;
        if (!Number.isFinite(py) || py < -size.height * 3 || py > size.height * 4) {
          lastY = null;
          continue;
        }
        path += `${lastY === null || Math.abs(py - lastY) > size.height ? "M" : "L"}${px},${py.toFixed(2)} `;
        lastY = py;
      }
      return { ...e, path, error: "", fn };
    } catch (err) {
      return { ...e, path: "", error: e.value ? (err as Error).message : "", fn: null };
    }
  });
  function zoom(factor: number) {
    setView((v) => ({ ...v, scale: Math.min(600, Math.max(12, v.scale * factor)) }));
  }
  function insert(text: string) {
    const input = inputs.current[active];
    const entry = expressions.find((e) => e.id === active);
    if (!entry) {
      add();
      return;
    }
    const start = input?.selectionStart ?? entry.value.length,
      end = input?.selectionEnd ?? start;
    const value =
      text === "⌫"
        ? entry.value.slice(0, Math.max(0, start - 1)) + entry.value.slice(end)
        : entry.value.slice(0, start) + text + entry.value.slice(end);
    update(expressions.map((e) => (e.id === active ? { ...e, value } : e)));
    input?.focus();
    setTimeout(
      () =>
        input?.setSelectionRange(
          text === "⌫" ? Math.max(0, start - 1) : start + text.length,
          text === "⌫" ? Math.max(0, start - 1) : start + text.length,
        ),
      0,
    );
  }
  function download() {
    if (!svg.current) return;
    const data = new XMLSerializer().serializeToString(svg.current);
    const url = URL.createObjectURL(new Blob([data], { type: "image/svg+xml" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "untitled-graph.svg";
    link.click();
    URL.revokeObjectURL(url);
  }
  const shareUrl = `${window.location.href.split("#")[0]}#${encodeURIComponent(JSON.stringify({ expressions, a }))}`;

  return (
    <div className="calculator">
      <header className="topbar">
        <div className="brand">
          <svg width="28" height="30" viewBox="0 0 28 30" fill="none">
            <path
              d="M2 22C8 22 5 8 12 8s3 14 10 14M5 27C11 27 8 3 16 3s3 13 10 13"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          </svg>
          <span>
            axiom<span className="brand-dot">.</span>
          </span>
        </div>
        <div className="header-divider" />
        <div className="document-title">
          Untitled Graph <span className="unsaved-dot" title="Local graph" />
        </div>
        <span className="workspace-label">GRAPHING CALCULATOR</span>
        <a className="download-python" href="./axiom_simple.py" download="axiom_simple.py">
          <Icon name="download" size={16} />
          Simple Python
        </a>
        <button
          className="share-button"
          onClick={() => {
            setModal("share");
            setCopied(false);
          }}
        >
          <Icon name="share" size={16} />
          <span>Share graph</span>
        </button>
      </header>
      <main>
        <aside className={`sidebar ${sidebar ? "" : "collapsed"}`}>
          <div className="expression-toolbar">
            <button className="add-button" onClick={add}>
              <Icon name="plus" size={18} /> Add expression
            </button>
            <div className="history-buttons">
              <button className="icon-button" title="Undo" disabled={!past.length} onClick={undo}>
                <Icon name="undo" size={17} />
              </button>
              <button className="icon-button" title="Redo" disabled={!future.length} onClick={redo}>
                <Icon name="redo" size={17} />
              </button>
            </div>
            <button
              className="icon-button collapse-button"
              title="Hide expressions"
              onClick={() => setSidebar(false)}
            >
              <Icon name="chevron" size={16} style={{ transform: "rotate(180deg)" }} />
            </button>
          </div>
          <div className="expression-area">
            <div className="section-heading">
              EXPRESSIONS <span>{expressions.length}</span>
            </div>
            {plots.map((entry, index) => (
              <div
                key={entry.id}
                className={`expression-row ${active === entry.id ? "selected" : ""}`}
                onClick={() => setActive(entry.id)}
              >
                <div className="expression-gutter">
                  <span className="row-number">{index + 1}</span>
                  <button
                    className={`color-toggle ${entry.visible ? "" : "off"}`}
                    style={{ "--plot-color": entry.color } as React.CSSProperties}
                    onClick={() =>
                      update(
                        expressions.map((e) =>
                          e.id === entry.id ? { ...e, visible: !e.visible } : e,
                        ),
                      )
                    }
                    aria-label={`${entry.visible ? "Hide" : "Show"} expression ${index + 1}`}
                  >
                    <svg width="19" height="15" viewBox="0 0 19 15">
                      <path
                        d="M1 11C5 11 4 3 9 3s4 8 9 8"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                      />
                    </svg>
                  </button>
                </div>
                <div className="expression-content">
                  <input
                    aria-label={`Expression ${index + 1}`}
                    ref={(el) => {
                      inputs.current[entry.id] = el;
                    }}
                    value={entry.value}
                    placeholder="Type an expression…"
                    spellCheck={false}
                    onFocus={() => setActive(entry.id)}
                    onChange={(event) =>
                      update(
                        expressions.map((e) =>
                          e.id === entry.id ? { ...e, value: event.target.value } : e,
                        ),
                      )
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") add();
                    }}
                  />
                  {entry.error && <span className="expression-error">{entry.error}</span>}
                </div>
                <button
                  className="delete-expression"
                  title="Delete expression"
                  onClick={() => update(expressions.filter((e) => e.id !== entry.id))}
                >
                  <Icon name="close" size={14} />
                </button>
              </div>
            ))}
            <div className="parameter-row">
              <div className="expression-gutter">
                <span className="row-number">{expressions.length + 1}</span>
                <span className="parameter-icon">a</span>
              </div>
              <div className="parameter-content">
                <div className="parameter-title">
                  <span>
                    a = <span>{a.toFixed(1)}</span>
                  </span>
                  <span className="parameter-badge">SLIDER</span>
                </div>
                <div className="slider-wrap">
                  <span>−5</span>
                  <input
                    aria-label="Parameter a"
                    type="range"
                    min="-5"
                    max="5"
                    step="0.1"
                    value={a}
                    onChange={(e) => setA(Number(e.target.value))}
                  />
                  <span>5</span>
                </div>
              </div>
            </div>
            <button className="new-expression" onClick={add}>
              <Icon name="plus" size={15} /> Add an expression
            </button>
            <div className="expression-hint">
              <span className="hint-line" />
              <span>A little curiosity. Infinite possibilities.</span>
            </div>
          </div>
          <div className="sidebar-footer">
            <div className="angle-label">
              <span className="status-dot" />
              {degrees ? "Degrees" : "Radians"}
            </div>
            <button
              className={`keyboard-toggle ${keyboard ? "is-active" : ""}`}
              onClick={() => setKeyboard(!keyboard)}
              title="Toggle math keyboard"
            >
              <Icon name="keyboard" size={20} />
              <span>Keyboard</span>
              <Icon
                name="chevron"
                size={12}
                style={{ transform: keyboard ? "rotate(90deg)" : "rotate(-90deg)" }}
              />
            </button>
          </div>
          {keyboard && (
            <div className="math-keyboard">
              {[
                "x",
                "y",
                "a",
                "^2",
                "^",
                "(",
                ")",
                "sin(",
                "cos(",
                "tan(",
                "7",
                "8",
                "9",
                "/",
                "sqrt(",
                "4",
                "5",
                "6",
                "*",
                "pi",
                "1",
                "2",
                "3",
                "-",
                "⌫",
                "0",
                ".",
                "=",
                "+",
                "abs(",
              ].map((key) => (
                <button key={key} onClick={() => insert(key)}>
                  {key}
                </button>
              ))}
            </div>
          )}
        </aside>
        <div className="graph" ref={graph}>
          {!sidebar && (
            <button
              className="reopen-panel graph-button"
              onClick={() => setSidebar(true)}
              title="Show expressions"
            >
              <Icon name="menu" />
            </button>
          )}
          <svg
            ref={svg}
            xmlns="http://www.w3.org/2000/svg"
            width={size.width}
            height={size.height}
            className={drag.current ? "dragging" : ""}
            onWheel={(e) => {
              zoom(e.deltaY < 0 ? 1.08 : 1 / 1.08);
            }}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              drag.current = { x: e.clientX, y: e.clientY, view };
              e.currentTarget.setPointerCapture(e.pointerId);
              setHover(null);
            }}
            onPointerMove={(e) => {
              if (drag.current)
                setView({
                  ...drag.current.view,
                  x: drag.current.view.x + e.clientX - drag.current.x,
                  y: drag.current.view.y + e.clientY - drag.current.y,
                });
              else {
                const bounds = e.currentTarget.getBoundingClientRect();
                const px = e.clientX - bounds.left;
                const py = e.clientY - bounds.top;
                const x = (px - ox) / view.scale;
                const nearest = plots
                  .filter((p) => p.visible && p.fn)
                  .map((p) => ({ x, y: p.fn!(x), color: p.color }))
                  .find((p) => Math.abs(oy - p.y * view.scale - py) < 14);
                setHover(nearest || null);
              }
            }}
            onPointerUp={() => {
              drag.current = null;
            }}
            onPointerCancel={() => {
              drag.current = null;
            }}
            onPointerLeave={() => setHover(null)}
          >
            <defs>
              <pattern
                id="small-grid"
                width={unit / 5}
                height={unit / 5}
                patternUnits="userSpaceOnUse"
                x={ox}
                y={oy}
              >
                <path
                  d={`M ${unit / 5} 0 L 0 0 0 ${unit / 5}`}
                  fill="none"
                  stroke="#1a1c20"
                  strokeWidth="1"
                />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="#101114" />
            {grid && (
              <>
                <rect width="100%" height="100%" fill="url(#small-grid)" />
                {xLines.map(({ pixel }, i) => (
                  <line
                    key={`x${i}`}
                    x1={pixel}
                    x2={pixel}
                    y1="0"
                    y2={size.height}
                    stroke="#2b2d32"
                    strokeWidth="1"
                  />
                ))}
                {yLines.map(({ pixel }, i) => (
                  <line
                    key={`y${i}`}
                    y1={pixel}
                    y2={pixel}
                    x1="0"
                    x2={size.width}
                    stroke="#2b2d32"
                    strokeWidth="1"
                  />
                ))}
              </>
            )}
            {axes && (
              <>
                <line x1={ox} x2={ox} y1="0" y2={size.height} stroke="#777a83" strokeWidth="1.2" />
                <line y1={oy} y2={oy} x1="0" x2={size.width} stroke="#777a83" strokeWidth="1.2" />
                {xLines
                  .filter((l) => Math.abs(l.value) > 0.01)
                  .map(({ pixel, value }, i) => (
                    <text
                      key={i}
                      x={pixel}
                      y={Math.max(18, Math.min(size.height - 12, oy + 23))}
                      textAnchor="middle"
                      fill="#8b8d96"
                      fontFamily="Inter, sans-serif"
                      fontSize="11"
                    >
                      {Number(value.toFixed(2))}
                    </text>
                  ))}
                {yLines
                  .filter((l) => Math.abs(l.value) > 0.01)
                  .map(({ pixel, value }, i) => (
                    <text
                      key={i}
                      x={Math.max(20, Math.min(size.width - 12, ox - 12))}
                      y={pixel + 4}
                      textAnchor="end"
                      fill="#8b8d96"
                      fontFamily="Inter, sans-serif"
                      fontSize="11"
                    >
                      {Number(value.toFixed(2))}
                    </text>
                  ))}
                <text
                  x={ox - 12}
                  y={oy + 23}
                  textAnchor="end"
                  fill="#8b8d96"
                  fontFamily="Inter, sans-serif"
                  fontSize="11"
                >
                  0
                </text>
                <text
                  x={size.width - 18}
                  y={Math.max(20, Math.min(size.height - 10, oy - 12))}
                  fill="#a3a4ab"
                  fontFamily="Georgia"
                  fontStyle="italic"
                  fontSize="15"
                >
                  x
                </text>
                <text
                  x={Math.max(12, Math.min(size.width - 20, ox + 12))}
                  y="21"
                  fill="#a3a4ab"
                  fontFamily="Georgia"
                  fontStyle="italic"
                  fontSize="15"
                >
                  y
                </text>
              </>
            )}
            {plots
              .filter((e) => e.visible)
              .map((e) => (
                <path
                  key={e.id}
                  d={e.path}
                  fill="none"
                  stroke={e.color}
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ))}
            {hover && (
              <g>
                <circle
                  cx={ox + hover.x * view.scale}
                  cy={oy - hover.y * view.scale}
                  r="5"
                  fill={hover.color}
                  stroke="#101114"
                  strokeWidth="2"
                />
                <rect
                  x={Math.min(size.width - 150, ox + hover.x * view.scale + 12)}
                  y={Math.max(8, oy - hover.y * view.scale - 38)}
                  width="136"
                  height="29"
                  rx="5"
                  fill="#292b31"
                />
                <text
                  x={Math.min(size.width - 140, ox + hover.x * view.scale + 22)}
                  y={Math.max(27, oy - hover.y * view.scale - 19)}
                  fill="#eee"
                  fontSize="12"
                  fontFamily="monospace"
                >
                  ({hover.x.toFixed(2)}, {hover.y.toFixed(2)})
                </text>
              </g>
            )}
          </svg>
          <div className="graph-tools">
            <button
              className={`graph-button settings-button ${settings ? "is-active" : ""}`}
              onClick={() => setSettings(!settings)}
              title="Graph settings"
            >
              <Icon name="settings" />
            </button>
            <div className="zoom-group">
              <button className="graph-button" title="Zoom in" onClick={() => zoom(1.25)}>
                <Icon name="plus" />
              </button>
              <button className="graph-button" title="Zoom out" onClick={() => zoom(0.8)}>
                <Icon name="minus" />
              </button>
            </div>
            <button
              className="graph-button"
              title="Reset view"
              onClick={() => setView({ x: 0, y: 0, scale: 64 })}
            >
              <Icon name="home" size={19} />
            </button>
          </div>
          {settings && (
            <div className="settings-panel">
              <div className="popover-title">
                Graph settings
                <button
                  className="icon-button"
                  onClick={() => setSettings(false)}
                  aria-label="Close settings"
                >
                  <Icon name="close" size={16} />
                </button>
              </div>
              <label>
                Grid
                <input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} />
              </label>
              <label>
                Axes & labels
                <input type="checkbox" checked={axes} onChange={(e) => setAxes(e.target.checked)} />
              </label>
              <div className="settings-caption">ANGLE MEASURE</div>
              <div className="segmented">
                <button className={!degrees ? "chosen" : ""} onClick={() => setDegrees(false)}>
                  Radians
                </button>
                <button className={degrees ? "chosen" : ""} onClick={() => setDegrees(true)}>
                  Degrees
                </button>
              </div>
            </div>
          )}
          <div className="graph-bottom">
            <div className="canvas-instruction">
              <span className="mouse-symbol" /> Drag to pan <span>·</span> Scroll to zoom
            </div>
            <div className="graph-bottom-right">
              <span className="live-label">
                <span className="status-dot" /> LIVE GRAPH
              </span>
              <button className="help-button" onClick={() => setModal("help")} title="Help">
                <Icon name="help" size={20} />
              </button>
            </div>
          </div>
          <div className="graph-watermark">
            axiom<span>.</span>
          </div>
        </div>
      </main>
      {modal && (
        <div className="modal-backdrop" onClick={() => setModal(null)}>
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label={modal === "share" ? "Share graph" : "Graphing tips"}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="modal-close icon-button"
              onClick={() => setModal(null)}
              aria-label="Close dialog"
            >
              <Icon name="close" />
            </button>
            {modal === "share" ? (
              <>
                <div className="modal-eyebrow">A GOOD IDEA IS WORTH SHARING</div>
                <h1>Share your graph.</h1>
                <p>Your expressions and slider value, all in one link.</p>
                <div className="share-input">
                  <input readOnly value={shareUrl} aria-label="Graph link" />
                  <button
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(shareUrl);
                        setCopied(true);
                      } catch {
                        setCopied(false);
                      }
                    }}
                  >
                    {copied ? (
                      <>
                        <Icon name="check" size={15} /> Copied
                      </>
                    ) : (
                      "Copy link"
                    )}
                  </button>
                </div>
                <button className="export-button" onClick={download}>
                  <Icon name="download" size={17} /> Download graph as SVG
                </button>
                <a className="export-button" href="./axiom.py" download="axiom.py">
                  <Icon name="download" size={17} /> Download original Axiom (personal version)
                </a>
                <a className="export-button" href="./axiom_simple.py" download="axiom_simple.py">
                  <Icon name="download" size={17} /> Download simple Python calculator
                </a>
              </>
            ) : (
              <>
                <div className="modal-eyebrow">ROOM TO EXPLORE</div>
                <h1>Meet your graph.</h1>
                <p>
                  Add an expression like <code>y = sin(x)</code>, <code>y = x^2</code>, or{" "}
                  <code>y = a cos(x)</code> to get started.
                </p>
                <ul className="help-list">
                  <li>
                    <strong>Make it move</strong>
                    <span>Adjust the a slider to explore your curves.</span>
                  </li>
                  <li>
                    <strong>Find a new perspective</strong>
                    <span>Drag the canvas to pan. Scroll to zoom.</span>
                  </li>
                  <li>
                    <strong>Look a little closer</strong>
                    <span>Hover over a curve to see its coordinates.</span>
                  </li>
                  <li>
                    <strong>Keep exploring</strong>
                    <span>Use sin, cos, tan, sqrt, abs, ln, log, and pi.</span>
                  </li>
                </ul>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
