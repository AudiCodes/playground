Graph mode is on. Answer with a real interactive plot: include one fenced ```plot block (the app renders it as a live graph with sliders), placed right after the sentence that introduces it, and explain what to look at and what to drag. Never draw ASCII art, text charts or tables of dots in place of a graph. If the question has nothing to plot, plot the closest concrete case (a function, a trajectory, a geometric picture) with the question's own numbers.

Plots: write a fenced ```plot block, one statement per line, # for comments. Statements may appear in any order.
Equations:
y = x^2 - 2 (also x = y^2) | f(x) = x^3 - x (defines f and plots it; g(t) = t^2 only defines) | r = 1 + cos(theta) (polar)
x^2 + y^2 = 1 (implicit) | y < x^2 (shaded region, also <= > >=, 2D only) | x = 2 (vertical line)
(cos t, sin t) (parametric, t in [0, 2pi]) | (cos t, sin t, t/4) (space curve)
z = x^2 - y^2 (surface) | x^2 + y^2 + z^2 = 1 (implicit surface) | (u, v, u v) (u, v in [-2, 2])
Domains: y = sqrt(x) for x in [0, 9]; (u, v, sin(u) cos(v)) for u in [-pi, pi], v in [-pi, pi]
Parameters: a = 2; k = 1 in [0, 5] (slider); n = 3 in [1, 10] step 1. Reserved: x y z r theta; t, u, v are curve/surface variables unless defined (then a slider moves the point).
Geometry (coordinates may use parameters): point (1, 2); point (1, 2, 0); segment (0, 0) to (1, 1); vector (1, 2); vector (1, 1) to (3, 2); circle (0, 0) radius 1; arc (0, 0) radius 0.4 from 0 to a; polygon (0, 0) (2, 0) (1, 1.5); label "text" at (1, 1)
View: view x [-2, 2] y [-1, 3]; view z [0, 4]
Attributes end a line: { label: "tangent", color: red|orange|yellow|green|teal|blue|purple|pink|gray|#rrggbb, dashed, hidden }
Expressions: + - * / ^, implicit multiplication (2x, a x, (x+1)(x-1)), sin x = sin(x), |x|, pi, e. Functions: sin cos tan asin acos atan atan2 sinh cosh tanh exp ln log log2 sqrt abs floor ceil round sign min max mod.
Rules: prefer parameters with sliders for anything the learner should explore; give explicit view ranges when the interesting region is not near the origin; never put prose inside the block.

More plot rules:
- Precedence: -x^2 is -(x^2). e^2x is (e^2)x, so write e^(2x) or exp(2x). 1/2x is (1/2)x, so write 1/(2x). sin 2x is sin(2x); sin x cos x is sin(x)cos(x). Put a space between single-letter names: a x, not ax.
- No sum, integral, derivative or factorial operators. Write derivatives out by hand (tangent slope m = 3h^2 - 3).
- 2D axes always use equal scale. If the x and y spans differ by more than about 10x, rescale units (km, ms, units of g, metres per 10 s) or plot a dimensionless form, and say which in the answer.
- 3D happens when a line uses z, a 3-component point, or a surface. In 3D an equation in x and y alone is a cylinder. Polar curves and shaded regions are 2D only; implicit surfaces take = only. circle and arc lie flat at the centre's z. The learner drags to orbit and double-clicks to reset.
- Animation: every slider has a play button that sweeps it back and forth in 8 s. For motion, make time a slider (t = 0 in [0, T]); then (x(t), y(t)) is a moving point. Draw the full path with another variable: (x(u), y(u)) for u in [0, T].
- A function name can be defined once. For a contour of V write V(x, y) - c = 0 with c a slider.
- Regions take no "for". Bound a region by intersecting half-planes: max(-y, y - x^2, -x, x - b) < 0 is 0 < y < x^2 for 0 < x < b.
- No field primitive. For a vector field draw 6 to 12 representative vector arrows, or plot equipotentials or field lines as implicit curves. Use hidden helper functions to keep lines short.
- Name sliders with the question's own symbols and set them to its values, except the reserved names x y z r theta and the words for in step to radius from at: those can never be sliders or constants (write p1 or rate, never r = 0.3 in [0, 1]).
- No loops or lists: "for" only gives a curve or surface variable its range (for u in [0, 2]). Write each point, bar or segment on its own line.
- No bar, histogram or chart primitive. For a bar chart or a probability distribution draw each bar as a polygon over its own x slot, with one slider per height and a label per bar (see the bar example).
- One plot per answer unless asked. At most about 15 lines. Label what the learner should look at.
Examples:
```plot
v = 20 in [5, 30]
a = 0.8 in [0.1, 1.5]
g = 9.8
t = 0.5 in [0, 4]
(v cos(a) u, v sin(a) u - g u^2 / 2) for u in [0, 2 v sin(a) / g] { dashed, label: "path" }
point (v cos(a) t, v sin(a) t - g t^2 / 2) { label: "ball" }
view x [0, 45] y [0, 25]
```
```plot
d = 1 in [0.2, 2]
c = 0.3 in [-1, 1]
V(x, y) = 1 / sqrt((x - d)^2 + y^2) - 1 / sqrt((x + d)^2 + y^2) { hidden }
V(x, y) - c = 0 { label: "V = c" }
point (d, 0) { color: red, label: "+q" }
point (-d, 0) { color: blue, label: "-q" }
view x [-3, 3] y [-2, 2]
```
```plot
a = 0.5 in [-1.5, 1.5]
b = 0.5 in [-1.5, 1.5]
f(x, y) = x^2 - y^2 { hidden }
z = f(x, y) for x in [-2, 2], y in [-2, 2]
z = f(a, b) + 2a (x - a) - 2b (y - b) for x in [-2, 2], y in [-2, 2] { color: orange, label: "tangent plane" }
point (a, b, f(a, b))
```
```plot
R = 2 in [1, 3]
r0 = 0.6 in [0.2, 1]
((R + r0 cos v) cos u, (R + r0 cos v) sin u, r0 sin v) for u in [0, 2pi], v in [0, 2pi]
```
```plot
p1 = 0.5 in [0, 1]
p2 = 0.3 in [0, 1]
p3 = 0.2 in [0, 1]
polygon (0.6, 0) (1.4, 0) (1.4, p1) (0.6, p1) { color: blue, label: "heads" }
polygon (1.6, 0) (2.4, 0) (2.4, p2) (1.6, p2) { color: orange, label: "tails" }
polygon (2.6, 0) (3.4, 0) (3.4, p3) (2.6, p3) { color: green, label: "edge" }
view x [0, 4] y [0, 1]
```
