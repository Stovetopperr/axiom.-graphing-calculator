#!/usr/bin/env python3
"""Axiom: a readable, single-file desktop graphing calculator.

Install the libraries used by the supplied team calculator:
    python -m pip install numpy sympy matplotlib
Run:
    python axiom_simple.py

Tkinter is also required (usually included with Python; Debian/Ubuntu users
may need the operating system's python3-tk package).

Six boxes accept one function each. Examples: y = sin(x), 2x, x^2/10 - 2.
Use parentheses for functions, such as sin(x), not sin x. Angles are radians.
ln and log mean natural logarithm; log10 is base ten, as in the supplied code.

Sections below: expression parsing, numerical helpers, CSV helpers, then UI.
The parser reads arithmetic with ast; it does not execute typed Python code.
Finder results are limited to the displayed x range. Numerical root searches
can miss very close or non-polynomial touching roots. Hole/asymptote detection
is for rational functions. This is a desktop app, not a web app or payload.

Adapted from the user's supplied team calculator and the simple Axiom version.
Review and understand changes, and follow your course's AI-assistance rules.
"""

import ast
import csv
import io
import math
import tokenize

try:
    import numpy as np
    import sympy as sp
    from matplotlib.figure import Figure
except ImportError as error:
    raise SystemExit(
        f"Missing calculator library: {error.name}\n"
        "Install libraries: python -m pip install numpy sympy matplotlib"
    ) from None

try:
    import tkinter as tk
    from tkinter import ttk, messagebox, filedialog
except ImportError:
    tk = None  # Numerical helpers can still be tested without a desktop.


X = sp.Symbol("x", real=True)
NUM_FUNCS = 6
COLORS = ["#1f77b4", "#d62728", "#2ca02c", "#9467bd", "#ff7f0e", "#17becf"]
FUNCTIONS = {
    "sin": sp.sin, "cos": sp.cos, "tan": sp.tan,
    "asin": sp.asin, "acos": sp.acos, "atan": sp.atan,
    "sinh": sp.sinh, "cosh": sp.cosh, "tanh": sp.tanh,
    "sqrt": sp.sqrt, "abs": sp.Abs, "exp": sp.exp,
    "ln": sp.log, "log": sp.log, "floor": sp.floor,
    "ceil": sp.ceiling, "sign": sp.sign,
    "log10": lambda value: sp.log(value) / sp.log(10),
}
CONSTANTS = {"x": X, "pi": sp.pi, "e": sp.E}
DEFAULT_WINDOW = {"xmin": -10, "xmax": 10, "ymin": -6, "ymax": 6}


# ---------------- EXPRESSION PARSING ----------------

def normalize_expression(text):
    """Allow y =, ^, and familiar implicit products like 2x or (x+1)(x-1)."""
    text = text.strip().lower().replace("−", "-").replace("^", "**")
    if "=" in text:
        left, text = text.split("=", 1)
        if left.strip() != "y":
            raise ValueError("Start equations with y =, or enter just the expression.")
    text = text.strip()
    if not text or len(text) > 200:
        raise ValueError("Enter an expression of 1 to 200 characters.")
    try:
        tokens = [
            token for token in tokenize.generate_tokens(io.StringIO(text).readline)
            if token.type not in (tokenize.ENDMARKER, tokenize.NEWLINE, tokenize.NL)
        ]
    except (tokenize.TokenError, IndentationError):
        raise ValueError("Check your parentheses.") from None
    result = []
    previous = None
    for token in tokens:
        if token.type not in (tokenize.NUMBER, tokenize.NAME, tokenize.OP):
            raise ValueError("Only numbers, x, and mathematical expressions are allowed.")
        if token.type == tokenize.NAME and token.string not in {*CONSTANTS, *FUNCTIONS}:
            raise ValueError(f"Unknown name: {token.string}")
        if previous:
            left_ends = previous.type in (tokenize.NUMBER, tokenize.NAME) or previous.string == ")"
            right_starts = token.type in (tokenize.NUMBER, tokenize.NAME) or token.string == "("
            function_call = previous.string in FUNCTIONS and token.string == "("
            if previous.string in FUNCTIONS and not function_call:
                raise ValueError("Functions need parentheses, for example sin(x).")
            if left_ends and right_starts and not function_call:
                result.append("*")
        result.append(token.string)
        previous = token
    return " ".join(result)


def expression_from_node(node):
    """Convert only approved arithmetic nodes into SymPy expressions."""
    if isinstance(node, ast.Constant):
        if type(node.value) not in (int, float) or not math.isfinite(node.value):
            raise ValueError("Only finite real numbers are allowed.")
        if abs(node.value) > 1_000_000_000_000:
            raise ValueError("Please use smaller numbers.")
        return sp.Integer(node.value) if type(node.value) is int else sp.Float(node.value)
    if isinstance(node, ast.Name) and node.id in CONSTANTS:
        return CONSTANTS[node.id]
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.UAdd, ast.USub)):
        value = expression_from_node(node.operand)
        return sp.Mul(-1, value, evaluate=False) if isinstance(node.op, ast.USub) else value
    if isinstance(node, ast.BinOp):
        left = expression_from_node(node.left)
        right = expression_from_node(node.right)
        # evaluate=False retains denominators so canceled holes can be found.
        if isinstance(node.op, ast.Add):
            return sp.Add(left, right, evaluate=False)
        if isinstance(node.op, ast.Sub):
            return sp.Add(left, sp.Mul(-1, right, evaluate=False), evaluate=False)
        if isinstance(node.op, ast.Mult):
            return sp.Mul(left, right, evaluate=False)
        if isinstance(node.op, ast.Div):
            return sp.Mul(left, sp.Pow(right, -1, evaluate=False), evaluate=False)
        if isinstance(node.op, ast.Pow):
            if right.free_symbols or not right.is_real or abs(float(right)) > 100:
                raise ValueError("Use a constant exponent between -100 and 100.")
            return sp.Pow(left, right, evaluate=False)
    if (
        isinstance(node, ast.Call) and isinstance(node.func, ast.Name)
        and node.func.id in FUNCTIONS and len(node.args) == 1 and not node.keywords
    ):
        return FUNCTIONS[node.func.id](expression_from_node(node.args[0]))
    raise ValueError("Use arithmetic, x, pi, e, or one of the listed math functions.")


def parse(text):
    """Read a function without eval() or SymPy's eval-based parse_expr()."""
    try:
        tree = ast.parse(normalize_expression(text), mode="eval")
    except SyntaxError:
        raise ValueError("Check the expression's spelling and parentheses.") from None
    if len(list(ast.walk(tree))) > 100:
        raise ValueError("Please use a simpler expression.")
    return expression_from_node(tree.body)


# ---------------- NUMERICAL HELPERS ----------------

def to_numpy(expr):
    """Return a function accepting arrays; hide non-real or undefined results."""
    function = sp.lambdify(X, expr, modules="numpy")

    def safe(xs):
        xs = np.asarray(xs, dtype=float)
        with np.errstate(all="ignore"):
            ys = np.asarray(function(xs), dtype=complex)
            ys = np.broadcast_to(ys, xs.shape)
            valid = np.isfinite(ys) & (np.abs(ys.imag) < 1e-9)
            return np.where(valid, ys.real, np.nan)
    return safe


def bisect(function, left, right, tolerance=1e-12):
    """Narrow a sign-changing interval down to a possible root."""
    low = function(np.array([left]))[0]
    for _ in range(100):
        middle = (left + right) / 2
        value = function(np.array([middle]))[0]
        if not np.isfinite(value):
            return None
        if value == 0 or right - left < tolerance:
            return middle
        if np.signbit(low) != np.signbit(value):
            right = middle
        else:
            left, low = middle, value
    return (left + right) / 2


def find_zero_crossings(function, xmin, xmax, count=4000):
    xs = np.linspace(xmin, xmax, count)
    ys = function(xs)
    roots = []
    for index in range(count):
        if not np.isfinite(ys[index]):
            continue
        if ys[index] == 0:
            roots.append(float(xs[index]))
        if index == count - 1 or not np.isfinite(ys[index + 1]):
            continue
        if np.signbit(ys[index]) != np.signbit(ys[index + 1]):
            root = bisect(function, xs[index], xs[index + 1])
            # A sign change across 1/x or tan(x) is not necessarily a root.
            if root is not None and abs(function(np.array([root]))[0]) < 1e-6:
                roots.append(float(root))
    return sorted(set(round(root, 8) for root in roots))


def find_roots_in_window(expr, xmin, xmax):
    function = to_numpy(expr)
    roots = find_zero_crossings(function, xmin, xmax)
    # Polynomial candidates also find touching roots such as (x-1)^2.
    numerator, _ = sp.fraction(sp.cancel(expr))
    try:
        polynomial = sp.Poly(numerator, X)
    except sp.PolynomialError:
        polynomial = None
    if polynomial is not None and 0 < polynomial.degree() <= 12:
        try:
            candidates = sp.nroots(polynomial, maxsteps=200)
        except Exception:
            # A numerical solver can fail to converge; retain scanned roots.
            candidates = []
        for candidate in candidates:
            value = complex(candidate)
            if abs(value.imag) < 1e-8 and xmin <= value.real <= xmax:
                residual = function(np.array([value.real]))[0]
                if np.isfinite(residual) and abs(residual) < 1e-6:
                    roots.append(value.real)
    return sorted(set(round(float(root), 8) for root in roots))


def find_discontinuities(expr, xmin, xmax):
    """Compare original rational denominators with the canceled expression."""
    if not expr.is_rational_function(X):
        return [], []
    denominators = [
        node.base for node in sp.preorder_traversal(expr)
        if isinstance(node, sp.Pow) and node.exp.is_negative
    ]
    if not denominators:
        return [], []
    original_denominator = sp.prod(denominators)
    if sp.degree(original_denominator, X) > 12:
        return [], []
    simplified = sp.cancel(expr)
    _, reduced_denominator = sp.fraction(simplified)
    holes, asymptotes = [], []
    for root in sp.solve(original_denominator, X):
        if root.is_real is not True:
            continue
        value = float(root)
        if not xmin <= value <= xmax:
            continue
        if sp.simplify(reduced_denominator.subs(X, root)) == 0:
            asymptotes.append(value)
        else:
            height = simplified.subs(X, root)
            if height.is_real and height.is_finite:
                holes.append((value, float(height)))
    return holes, asymptotes


def break_asymptotes(ys, ymin, ymax):
    ys = ys.copy()
    jumps = np.abs(np.diff(ys)) > (ymax - ymin) * 3
    ys[np.flatnonzero(jumps) + 1] = np.nan
    return ys


# ---------------- CSV HELPERS ----------------

def read_csv_columns(filename, x_column, y_column):
    """Keep an x/y pair only when BOTH values are valid numbers."""
    if x_column == y_column:
        raise ValueError("Choose two different columns.")
    xs, ys = [], []
    with open(filename, newline="", encoding="utf-8-sig") as file:
        reader = csv.reader(file)
        headers = next(reader, [])
        if min(x_column, y_column) < 0 or max(x_column, y_column) >= len(headers):
            raise ValueError("Choose existing CSV columns.")
        for row in reader:
            try:
                x, y = float(row[x_column]), float(row[y_column])
            except (ValueError, IndexError):
                continue
            if np.isfinite(x) and np.isfinite(y):
                xs.append(x)
                ys.append(y)
    if not xs:
        raise ValueError("No valid numerical data pairs found.")
    return np.array(xs), np.array(ys)


def write_graph_csv(filename, functions, xmin, xmax):
    xs = np.linspace(xmin, xmax, 1000)
    values = [to_numpy(expr)(xs) for _, _, expr in functions]
    with open(filename, "w", newline="", encoding="utf-8") as file:
        writer = csv.writer(file)
        writer.writerow(["x"] + [f"f{index + 1}: {text}" for index, text, _ in functions])
        for position, x in enumerate(xs):
            writer.writerow([x] + [
                column[position] if np.isfinite(column[position]) else ""
                for column in values
            ])


# ---------------- DESKTOP INTERFACE ----------------

class GraphingCalculator:
    def __init__(self, root):
        self.root = root
        self.entries, self.visible, self.previews = [], [], []
        self.markers = []
        self.csv_data = None
        self.csv_label = ""
        self.functions = []  # Last successfully parsed visible expressions.
        self.plotted_limits = None
        self.pending_navigation = None
        root.title("Axiom — Python Calculator")
        root.geometry("1300x850")
        root.minsize(950, 700)
        self.build_ui()
        self.entries[0].insert(0, "sin(x)")
        self.entries[1].insert(0, "x^2 / 10 - 2")
        self.plot()

    def build_ui(self):
        from matplotlib.backends.backend_tkagg import FigureCanvasTkAgg, NavigationToolbar2Tk

        side = ttk.Frame(self.root, padding=10, width=380)
        side.pack(side="left", fill="y")
        ttk.Label(side, text="Functions — one per box").pack(anchor="w", pady=(0, 6))
        for index in range(NUM_FUNCS):
            row = ttk.Frame(side)
            row.pack(fill="x", pady=2)
            visible = tk.BooleanVar(value=True)
            ttk.Checkbutton(row, variable=visible, command=self.plot).pack(side="left")
            tk.Label(row, text=f"f{index + 1}", fg=COLORS[index]).pack(side="left", padx=4)
            entry = ttk.Entry(row, width=32)
            entry.pack(side="left", fill="x", expand=True)
            entry.bind("<Return>", lambda event: self.plot())
            preview = ttk.Label(side, text="", foreground="#666666", wraplength=330)
            preview.pack(anchor="w", padx=40)
            entry.bind("<KeyRelease>", lambda event, i=index: self.update_preview(i))
            self.entries.append(entry)
            self.visible.append(visible)
            self.previews.append(preview)

        ttk.Label(side, text="Use 2x or 2*x. Functions use parentheses.\n"
                  "sin, cos, tan, sqrt, abs, ln, log10, exp; radians.").pack(anchor="w", pady=6)
        bounds = ttk.LabelFrame(side, text="Graph window", padding=5)
        bounds.pack(fill="x", pady=5)
        self.win = {}
        for position, (name, value) in enumerate(DEFAULT_WINDOW.items()):
            row, column = divmod(position, 2)
            ttk.Label(bounds, text=name).grid(row=row, column=column * 2, padx=4)
            entry = ttk.Entry(bounds, width=8)
            entry.insert(0, str(value))
            entry.grid(row=row, column=column * 2 + 1, pady=3)
            entry.bind("<Return>", lambda event: self.plot())
            self.win[name] = entry
        self.show_deriv = tk.BooleanVar(value=False)
        ttk.Checkbutton(side, text="Show derivatives", variable=self.show_deriv,
                        command=self.plot).pack(anchor="w")
        buttons = ttk.Frame(side)
        buttons.pack(fill="x", pady=6)
        for label, command in [
            ("Plot", self.plot), ("Reset view", self.reset_view),
            ("Clear all", self.clear_all),
        ]:
            ttk.Button(buttons, text=label, command=command).pack(side="left", expand=True, fill="x")

        notebook = ttk.Notebook(side)
        notebook.pack(fill="both", expand=True)
        calculator = ttk.Frame(notebook, padding=6)
        finder = ttk.Frame(notebook, padding=6)
        data = ttk.Frame(notebook, padding=6)
        notebook.add(calculator, text="Calculator")
        notebook.add(finder, text="Finder")
        notebook.add(data, text="Data")

        self.calc_entry = ttk.Entry(calculator)
        self.calc_entry.pack(fill="x", pady=5)
        self.calc_entry.bind("<Return>", lambda event: self.calculate())
        ttk.Button(calculator, text="Calculate", command=self.calculate).pack(fill="x")
        self.calc_out = ttk.Label(calculator, text="", wraplength=320)
        self.calc_out.pack(anchor="w", pady=8)
        ttk.Label(calculator, text="Examples: sqrt(16) + 2^3\n"
                  "Symbolic: (x+1)^2 - x^2\nln/log = natural log; log10 = base ten.").pack(anchor="w")

        for label, command in [
            ("Find roots (all visible functions)", self.find_roots),
            ("Find intersections", self.find_intersections),
            ("Find holes / asymptotes", self.show_discontinuities),
            ("Simplify first visible function", self.simplify_function),
            ("Clear markers", self.clear_markers),
        ]:
            ttk.Button(finder, text=label, command=command).pack(fill="x", pady=2)
        self.output = tk.Text(finder, height=6, width=38, state="disabled", wrap="word")
        self.output.pack(fill="both", expand=True, pady=5)

        ttk.Button(data, text="Import CSV", command=self.import_csv).pack(fill="x", pady=3)
        ttk.Button(data, text="Export graph CSV", command=self.export_csv).pack(fill="x", pady=3)
        ttk.Button(data, text="Clear imported data", command=self.clear_data).pack(fill="x", pady=3)
        self.data_status = ttk.Label(data, text="No CSV loaded.", wraplength=320)
        self.data_status.pack(anchor="w", pady=10)

        right = ttk.Frame(self.root)
        right.pack(side="right", fill="both", expand=True)
        self.figure = Figure(figsize=(7, 5), dpi=100)
        self.ax = self.figure.add_subplot(111)
        self.canvas = FigureCanvasTkAgg(self.figure, master=right)
        NavigationToolbar2Tk(self.canvas, right).update()
        self.canvas.get_tk_widget().pack(fill="both", expand=True)
        self.status = ttk.Label(right, text="Ready")
        self.status.pack(anchor="w", padx=6, pady=4)
        self.canvas.mpl_connect("motion_notify_event", self.on_move)
        # Read limits only after a toolbar gesture ends, not during axes redraws.
        self.canvas.mpl_connect("button_release_event", self.sync_window)
        self.canvas.mpl_connect("draw_event", self.sync_window)

    def log(self, message):
        self.output.config(state="normal")
        self.output.insert("end", message + "\n")
        self.output.see("end")
        self.output.config(state="disabled")

    def update_preview(self, index):
        text = self.entries[index].get().strip()
        try:
            preview = str(parse(text)) if text else ""
        except (ValueError, TypeError, ArithmeticError):
            preview = ""
        self.previews[index].config(text=preview)

    def get_window(self):
        try:
            values = {name: float(entry.get()) for name, entry in self.win.items()}
        except ValueError:
            raise ValueError("Window values must be numbers.") from None
        if not all(math.isfinite(value) for value in values.values()):
            raise ValueError("Window values must be finite numbers.")
        if values["xmin"] >= values["xmax"] or values["ymin"] >= values["ymax"]:
            raise ValueError("Window min must be less than max.")
        return values

    def active_functions(self):
        functions = []
        for index, (entry, visible) in enumerate(zip(self.entries, self.visible)):
            text = entry.get().strip()
            if text and visible.get():
                try:
                    functions.append((index, text, parse(text)))
                except (ValueError, TypeError, ArithmeticError) as error:
                    raise ValueError(f"Function {index + 1}: {error}") from None
        return functions

    def sync_window(self, event=None):
        limits = (*self.ax.get_xlim(), *self.ax.get_ylim())
        for name, value in zip(DEFAULT_WINDOW, limits):
            self.win[name].delete(0, "end")
            self.win[name].insert(0, f"{value:.10g}")
        if (
            self.plotted_limits is not None
            and not np.allclose(limits, self.plotted_limits, rtol=1e-9, atol=1e-12)
            and self.pending_navigation is None
        ):
            # Debounce toolbar gestures and sample newly exposed x values.
            self.pending_navigation = self.root.after(100, self.replot_navigation)

    def replot_navigation(self):
        self.pending_navigation = None
        self.plot()

    def on_move(self, event):
        if event.inaxes is self.ax and event.xdata is not None and event.ydata is not None:
            self.status.config(text=f"x = {event.xdata:.5g}, y = {event.ydata:.5g}")

    def plot(self):
        try:
            window = self.get_window()
            functions = self.active_functions()
            self.draw(window, functions)
            self.functions = functions
            for index in range(NUM_FUNCS):
                self.update_preview(index)
        except (ValueError, TypeError, ArithmeticError, NotImplementedError) as error:
            messagebox.showerror("Graph error", str(error), parent=self.root)

    def draw(self, window, functions):
        ax = self.ax
        ax.clear()
        ax.axhline(0, color="black", linewidth=1)
        ax.axvline(0, color="black", linewidth=1)
        ax.grid(True, alpha=0.3)
        xmin, xmax = window["xmin"], window["xmax"]
        ymin, ymax = window["ymin"], window["ymax"]
        xs = np.linspace(xmin, xmax, 3000)
        for index, text, expr in functions:
            ys = break_asymptotes(to_numpy(expr)(xs), ymin, ymax)
            ax.plot(xs, ys, color=COLORS[index], label=f"f{index + 1}: {text}")
            holes, asymptotes = find_discontinuities(expr, xmin, xmax)
            for x, y in holes:
                ax.plot(x, y, "o", markerfacecolor="white", markeredgecolor=COLORS[index])
            for x in asymptotes:
                ax.axvline(x, color=COLORS[index], linestyle="--", alpha=0.6)
            if self.show_deriv.get():
                derivative = sp.diff(expr, X)
                values = break_asymptotes(to_numpy(derivative)(xs), ymin, ymax)
                ax.plot(xs, values, "--", color=COLORS[index], label=f"f{index + 1}'")
        if self.csv_data is not None:
            ax.scatter(*self.csv_data, color="black", s=18, label=self.csv_label)
        for x, y in self.markers:
            ax.plot(x, y, "ko", markersize=5)
            ax.annotate(f"({x:.4g}, {y:.4g})", (x, y),
                        textcoords="offset points", xytext=(6, 6), fontsize=8)
        ax.set(xlim=(xmin, xmax), ylim=(ymin, ymax), xlabel="x", ylabel="y")
        self.plotted_limits = (xmin, xmax, ymin, ymax)
        if functions or self.csv_data is not None:
            ax.legend(fontsize=8)
        self.figure.tight_layout()
        self.canvas.draw_idle()

    def reset_view(self):
        for name, value in DEFAULT_WINDOW.items():
            self.win[name].delete(0, "end")
            self.win[name].insert(0, str(value))
        self.plot()

    def clear_markers(self):
        self.markers.clear()
        self.plot()

    def clear_all(self):
        for entry in self.entries:
            entry.delete(0, "end")
        self.markers.clear()
        self.csv_data = None
        self.data_status.config(text="No CSV loaded.")
        self.plot()

    # ---------------- CALCULATOR AND FINDER BUTTONS ----------------

    def calculate(self):
        text = self.calc_entry.get().strip()
        if not text:
            return
        try:
            expr = parse(text)
            result = sp.simplify(expr) if expr.free_symbols else sp.N(expr, 12)
            self.calc_out.config(text=sp.pretty(result))
            self.log(f"{text} = {result}")
        except (ValueError, TypeError, ArithmeticError, NotImplementedError) as error:
            self.calc_out.config(text=f"Error: {error}")

    def simplify_function(self):
        try:
            functions = self.active_functions()
            if not functions:
                raise ValueError("Enter at least one visible function.")
            index, text, expr = functions[0]
            simplified = sp.simplify(expr)
            self.entries[index].delete(0, "end")
            self.entries[index].insert(0, str(simplified))
            self.log(f"f{index + 1}: {text} simplifies to {simplified}")
            self.log("Simplifying may remove holes from the original expression.")
            self.plot()
        except (ValueError, TypeError, ArithmeticError, NotImplementedError) as error:
            messagebox.showerror("Simplify", str(error), parent=self.root)

    def find_roots(self):
        try:
            window = self.get_window()
            functions = self.active_functions()
            if not functions:
                raise ValueError("Enter at least one visible function.")
            for index, text, expr in functions:
                if sp.simplify(expr) == 0:
                    self.log(f"f{index + 1}: zero everywhere it is defined.")
                    continue
                roots = find_roots_in_window(expr, window["xmin"], window["xmax"])
                self.log(f"f{index + 1} roots: " +
                         (", ".join(f"{root:.6g}" for root in roots) or "none found"))
                self.markers.extend((root, 0.0) for root in roots)
            self.plot()
        except (ValueError, TypeError, ArithmeticError, NotImplementedError) as error:
            messagebox.showerror("Find roots", str(error), parent=self.root)

    def find_intersections(self):
        try:
            window = self.get_window()
            functions = self.active_functions()
            if len(functions) < 2:
                raise ValueError("Enter at least two visible functions.")
            for position, (first, _, expr_a) in enumerate(functions):
                for second, _, expr_b in functions[position + 1:]:
                    difference = sp.simplify(expr_a - expr_b)
                    if difference == 0:
                        self.log(f"f{first + 1} and f{second + 1} coincide where both are defined.")
                        continue
                    roots = find_roots_in_window(difference, window["xmin"], window["xmax"])
                    fa, fb = to_numpy(expr_a), to_numpy(expr_b)
                    points = []
                    for x in roots:
                        ya, yb = fa(np.array([x]))[0], fb(np.array([x]))[0]
                        if np.isfinite(ya) and np.isfinite(yb) and abs(ya - yb) < 1e-6:
                            points.append((x, float(ya)))
                    self.markers.extend(points)
                    self.log(f"f{first + 1} / f{second + 1}: " +
                             (", ".join(f"({x:.5g}, {y:.5g})" for x, y in points) or "none found"))
            self.plot()
        except (ValueError, TypeError, ArithmeticError, NotImplementedError) as error:
            messagebox.showerror("Intersections", str(error), parent=self.root)

    def show_discontinuities(self):
        try:
            window = self.get_window()
            functions = self.active_functions()
            if not functions:
                raise ValueError("Enter at least one visible function.")
            for index, text, expr in functions:
                holes, asymptotes = find_discontinuities(expr, window["xmin"], window["xmax"])
                self.log(f"f{index + 1}: {text}")
                for x, y in holes:
                    self.log(f"  Hole: ({x:.5g}, {y:.5g})")
                for x in asymptotes:
                    self.log(f"  Vertical asymptote: x = {x:.5g}")
                if not holes and not asymptotes:
                    self.log("  No rational-function holes/asymptotes found in this window.")
            self.plot()
        except (ValueError, TypeError, ArithmeticError, NotImplementedError) as error:
            messagebox.showerror("Discontinuities", str(error), parent=self.root)

    # ---------------- DATA BUTTONS ----------------

    def import_csv(self):
        filename = filedialog.askopenfilename(
            parent=self.root, title="Select CSV file", filetypes=[("CSV files", "*.csv")]
        )
        if not filename:
            return
        try:
            with open(filename, newline="", encoding="utf-8-sig") as file:
                headers = next(csv.reader(file), [])
            if len(headers) < 2:
                raise ValueError("CSV needs a header row and at least two columns.")
        except (OSError, UnicodeError, ValueError, csv.Error) as error:
            messagebox.showerror("CSV import", str(error), parent=self.root)
            return
        dialog = tk.Toplevel(self.root)
        dialog.title("Select CSV columns")
        dialog.transient(self.root)
        dialog.grab_set()
        labels = [f"{index + 1}: {header}" for index, header in enumerate(headers)]
        ttk.Label(dialog, text="X column").pack(padx=20, pady=5)
        x_box = ttk.Combobox(dialog, values=labels, state="readonly", width=35)
        x_box.current(0)
        x_box.pack(padx=20)
        ttk.Label(dialog, text="Y column").pack(pady=5)
        y_box = ttk.Combobox(dialog, values=labels, state="readonly", width=35)
        y_box.current(1)
        y_box.pack(padx=20)

        def load_data():
            try:
                x_index, y_index = x_box.current(), y_box.current()
                data = read_csv_columns(filename, x_index, y_index)
                self.csv_data = data
                self.csv_label = f"{headers[y_index]} vs {headers[x_index]}"
                self.data_status.config(text=f"{self.csv_label}: {len(data[0])} points")
                dialog.destroy()
                self.plot()
            except (OSError, UnicodeError, ValueError, csv.Error) as error:
                messagebox.showerror("CSV import", str(error), parent=dialog)
        ttk.Button(dialog, text="Import", command=load_data).pack(pady=15)

    def export_csv(self):
        try:
            window = self.get_window()
            functions = self.active_functions()
            if not functions:
                raise ValueError("Enter at least one visible function.")
            filename = filedialog.asksaveasfilename(
                parent=self.root, title="Export graph data", defaultextension=".csv",
                filetypes=[("CSV files", "*.csv")],
            )
            if filename:
                write_graph_csv(filename, functions, window["xmin"], window["xmax"])
                self.data_status.config(text="Exported 1000 graph samples.")
        except (OSError, ValueError, TypeError, ArithmeticError, csv.Error) as error:
            messagebox.showerror("CSV export", str(error), parent=self.root)

    def clear_data(self):
        self.csv_data = None
        self.data_status.config(text="No CSV loaded.")
        self.plot()


def main():
    if tk is None:
        raise SystemExit(
            "Tkinter is required. Install python3-tk on Debian/Ubuntu, or use "
            "a Windows/macOS Python installation with Tcl/Tk."
        )
    try:
        root = tk.Tk()
    except tk.TclError as error:
        raise SystemExit(f"Could not open a desktop window: {error}") from None
    GraphingCalculator(root)
    root.mainloop()


if __name__ == "__main__":
    main()
