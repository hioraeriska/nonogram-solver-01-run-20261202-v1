import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? "/input";
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;
const PLACEMENT_CAP = 64;
const NODE_BUDGET = 250;
const DEPTH_LIMIT = 800;
const PROBE_BUDGET = 1000;
const SCRATCH_N = 129;
const SCRATCH_K = 129;
const SCRATCH_SIZE = SCRATCH_N * SCRATCH_K;
const FBUF = new Uint8Array(SCRATCH_SIZE);
const BBUF = new Uint8Array(SCRATCH_SIZE);
const EBUF = new Int32Array(SCRATCH_N);
const CBUF = new Float64Array(SCRATCH_SIZE);
const PREBUF = new Float64Array(SCRATCH_SIZE);
const SUFBUF = new Float64Array(SCRATCH_SIZE);

type Puzzle = { width: number; height: number; rows: number[][]; cols: number[][] };
type Grid = number[][];

function parseClue(line: string): number[] {
  const t = line.trim();
  if (t === "" || t === "0") return [];
  return t.split(/\s+/).map(Number);
}

function parsePuzzle(text: string): Puzzle {
  const raw = text.split("\n");
  while (raw.length > 0 && raw[raw.length - 1].trim() === "") raw.pop();
  const parts = raw[0].trim().split(/\s+/).map(Number);
  const width = parts[0];
  const height = parts[1];
  const rows: number[][] = [];
  const cols: number[][] = [];
  for (let i = 0; i < height; i++) rows.push(parseClue(raw[1 + i] ?? "0"));
  for (let j = 0; j < width; j++) cols.push(parseClue(raw[1 + height + j] ?? "0"));
  return { width, height, rows, cols };
}

function cluesOfLine(line: number[]): number[] {
  const out: number[] = [];
  let run = 0;
  for (const v of line) {
    if (v === FILLED) run++;
    else if (run > 0) { out.push(run); run = 0; }
  }
  if (run > 0) out.push(run);
  return out;
}

function sameClue(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function lineSolve(clue: number[], known: number[]): { ok: boolean; changed: number[] } {
  const n = known.length;
  const k = clue.length;
  let hasUnknown = false;
  for (let i = 0; i < n; i++) if (known[i] === UNKNOWN) { hasUnknown = true; break; }
  if (!hasUnknown) return { ok: sameClue(cluesOfLine(known), clue), changed: [] };
  const stride = k + 1;
  const emptyPref = EBUF;
  emptyPref[0] = 0;
  for (let i = 0; i < n; i++) emptyPref[i + 1] = emptyPref[i] + (known[i] === EMPTY ? 1 : 0);
  const blockOk = (s: number, len: number): boolean => emptyPref[s + len] - emptyPref[s] === 0;
  const F = FBUF;
  F.fill(0, 0, (n + 1) * stride);
  F[0] = 1;
  for (let i = 1; i <= n; i++) F[i * stride] = F[(i - 1) * stride] && known[i - 1] !== FILLED ? 1 : 0;
  for (let b = 1; b <= k; b++) {
    const L = clue[b - 1];
    for (let i = 1; i <= n; i++) {
      let ok = 0;
      if (known[i - 1] !== FILLED && F[(i - 1) * stride + b]) ok = 1;
      if (!ok && i >= L && blockOk(i - L, L)) {
        if (i - L === 0) { if (b - 1 === 0) ok = 1; }
        else if (known[i - L - 1] !== FILLED && F[(i - L - 1) * stride + b - 1]) ok = 1;
      }
      F[i * stride + b] = ok;
    }
  }
  if (!F[n * stride + k]) return { ok: false, changed: [] };
  const B = BBUF;
  B.fill(0, 0, (n + 1) * stride);
  B[n * stride + k] = 1;
  for (let i = n - 1; i >= 0; i--) B[i * stride + k] = B[(i + 1) * stride + k] && known[i] !== FILLED ? 1 : 0;
  for (let b = k - 1; b >= 0; b--) {
    const L = clue[b];
    for (let i = n - 1; i >= 0; i--) {
      let ok = 0;
      if (known[i] !== FILLED && B[(i + 1) * stride + b]) ok = 1;
      if (!ok && i + L <= n && blockOk(i, L)) {
        if (i + L === n) { if (b + 1 === k) ok = 1; }
        else if (known[i + L] !== FILLED && B[(i + L + 1) * stride + b + 1]) ok = 1;
      }
      B[i * stride + b] = ok;
    }
  }
  const changed: number[] = [];
  for (let j = 0; j < n; j++) {
    if (known[j] !== UNKNOWN) continue;
    let mayEmpty = false;
    for (let b = 0; b <= k; b++) {
      if (F[j * stride + b] && B[(j + 1) * stride + b]) { mayEmpty = true; break; }
    }
    let mayFill = false;
    for (let b = 0; b < k && !mayFill; b++) {
      const L = clue[b];
      const sMin = Math.max(0, j - L + 1);
      const sMax = Math.min(j, n - L);
      for (let s = sMin; s <= sMax; s++) {
        const e = s + L;
        if (s === 0) { if (!F[b]) continue; }
        else {
          if (known[s - 1] === FILLED) continue;
          if (!F[(s - 1) * stride + b]) continue;
        }
        if (!blockOk(s, L)) continue;
        if (e < n && known[e] === FILLED) continue;
        if (e === n ? B[n * stride + b + 1] : B[(e + 1) * stride + b + 1]) { mayFill = true; break; }
      }
    }
    if (!mayEmpty && !mayFill) return { ok: false, changed: [] };
    if (mayFill && !mayEmpty) { known[j] = FILLED; changed.push(j); }
    else if (mayEmpty && !mayFill) { known[j] = EMPTY; changed.push(j); }
  }
  return { ok: true, changed };
}

function countPlacements(clue: number[], known: number[]): number {
  const n = known.length;
  const k = clue.length;
  const stride = k + 1;
  const emptyPref = EBUF;
  emptyPref[0] = 0;
  for (let i = 0; i < n; i++) emptyPref[i + 1] = emptyPref[i] + (known[i] === EMPTY ? 1 : 0);
  const blockOk = (s: number, len: number): boolean => emptyPref[s + len] - emptyPref[s] === 0;
  const cap = PLACEMENT_CAP + 1;
  const C = CBUF;
  C.fill(0, 0, (n + 1) * stride);
  C[0] = 1;
  for (let i = 1; i <= n; i++) C[i * stride] = known[i - 1] === FILLED ? 0 : C[(i - 1) * stride];
  for (let b = 1; b <= k; b++) {
    const L = clue[b - 1];
    for (let i = 1; i <= n; i++) {
      let total = 0;
      if (known[i - 1] !== FILLED) total += C[(i - 1) * stride + b];
      if (i >= L && blockOk(i - L, L)) {
        if (i - L === 0) { if (b - 1 === 0) total += 1; }
        else if (known[i - L - 1] !== FILLED) total += C[(i - L - 1) * stride + b - 1];
      }
      C[i * stride + b] = total > cap ? cap : total;
    }
  }
  return C[n * stride + k];
}

function enumPlacements(clue: number[], known: number[]): number[][] {
  const n = known.length;
  const k = clue.length;
  const out: number[][] = [];
  const cells = new Array<number>(n).fill(EMPTY);
  const place = (b: number, pos: number): void => {
    if (out.length > PLACEMENT_CAP) return;
    if (b > 0 && known[pos - 1] === FILLED) return;
    if (b === k) {
      const from = k > 0 ? pos - 1 : 0;
      for (let j = from; j < n; j++) if (known[j] === FILLED) return;
      out.push(cells.slice());
      return;
    }
    const L = clue[b];
    let rest = 0;
    for (let t = b + 1; t < k; t++) rest += clue[t] + 1;
    for (let s = pos; s + L + rest <= n; s++) {
      let bad = false;
      for (let j = pos; j < s; j++) {
        if (known[j] === FILLED) { bad = true; break; }
      }
      if (bad) break;
      for (let j = s; j < s + L; j++) {
        if (known[j] === EMPTY) { bad = true; break; }
      }
      if (bad) continue;
      for (let j = s; j < s + L; j++) cells[j] = FILLED;
      place(b + 1, s + L + 1);
      for (let j = s; j < s + L; j++) cells[j] = EMPTY;
      if (out.length > PLACEMENT_CAP) return;
    }
  };
  place(0, 0);
  return out;
}

function branchCell(clue: number[], known: number[]): { index: number; frac: number } {
  const n = known.length;
  const k = clue.length;
  const stride = k + 1;
  const emptyPref = EBUF;
  emptyPref[0] = 0;
  for (let i = 0; i < n; i++) emptyPref[i + 1] = emptyPref[i] + (known[i] === EMPTY ? 1 : 0);
  const blockOk = (s: number, len: number): boolean => emptyPref[s + len] - emptyPref[s] === 0;
  const pre = PREBUF;
  pre.fill(0, 0, (n + 1) * stride);
  pre[0] = 1;
  for (let i = 1; i <= n; i++) pre[i * stride] = known[i - 1] === FILLED ? 0 : pre[(i - 1) * stride];
  for (let b = 1; b <= k; b++) {
    const L = clue[b - 1];
    for (let i = 1; i <= n; i++) {
      let total = 0;
      if (known[i - 1] !== FILLED) total += pre[(i - 1) * stride + b];
      if (i >= L && blockOk(i - L, L)) {
        if (i - L === 0) { if (b - 1 === 0) total += 1; }
        else if (known[i - L - 1] !== FILLED) total += pre[(i - L - 1) * stride + b - 1];
      }
      pre[i * stride + b] = total;
    }
  }
  const suf = SUFBUF;
  suf.fill(0, 0, (n + 1) * stride);
  suf[n * stride + k] = 1;
  for (let i = n - 1; i >= 0; i--) suf[i * stride + k] = known[i] === FILLED ? 0 : suf[(i + 1) * stride + k];
  for (let b = k - 1; b >= 0; b--) {
    const L = clue[b];
    for (let i = n - 1; i >= 0; i--) {
      let total = 0;
      if (known[i] !== FILLED) total += suf[(i + 1) * stride + b];
      if (i + L <= n && blockOk(i, L)) {
        if (i + L === n) { if (b + 1 === k) total += 1; }
        else if (known[i + L] !== FILLED) total += suf[(i + L + 1) * stride + b + 1];
      }
      suf[i * stride + b] = total;
    }
  }
  const total = pre[n * stride + k];
  let bestIdx = -1;
  let bestFrac = 0.5;
  let bestDist = 2;
  for (let j = 0; j < n; j++) {
    if (known[j] !== UNKNOWN) continue;
    let fill = 0;
    for (let b = 0; b < k; b++) {
      const L = clue[b];
      const sMin = Math.max(0, j - L + 1);
      const sMax = Math.min(j, n - L);
      for (let s = sMin; s <= sMax; s++) {
        const e = s + L;
        let before = 0;
        if (s === 0) before = pre[b];
        else if (known[s - 1] !== FILLED) before = pre[(s - 1) * stride + b];
        if (before === 0) continue;
        if (!blockOk(s, L)) continue;
        let after = 0;
        if (e === n) after = suf[n * stride + b + 1];
        else if (known[e] !== FILLED) after = suf[(e + 1) * stride + b + 1];
        fill += before * after;
      }
    }
    const frac = total > 0 ? fill / total : 0.5;
    const dist = Math.abs(frac - 0.5);
    if (dist < bestDist) { bestDist = dist; bestIdx = j; bestFrac = frac; }
  }
  if (bestIdx < 0) bestIdx = known.indexOf(UNKNOWN);
  return { index: bestIdx, frac: bestFrac };
}

function propagate(grid: Grid, rows: number[][], cols: number[][], rowDirty: boolean[], colDirty: boolean[]): boolean {
  const H = grid.length;
  const W = grid[0].length;
  for (;;) {
    let pending = false;
    for (let r = 0; r < H; r++) {
      if (!rowDirty[r]) continue;
      rowDirty[r] = false;
      const res = lineSolve(rows[r], grid[r]);
      if (!res.ok) return false;
      for (const c of res.changed) {
        if (!colDirty[c]) { colDirty[c] = true; pending = true; }
      }
    }
    for (let c = 0; c < W; c++) {
      if (!colDirty[c]) continue;
      colDirty[c] = false;
      const col = new Array<number>(H);
      for (let r = 0; r < H; r++) col[r] = grid[r][c];
      const res = lineSolve(cols[c], col);
      if (!res.ok) return false;
      for (const r of res.changed) {
        grid[r][c] = col[r];
        if (!rowDirty[r]) { rowDirty[r] = true; pending = true; }
      }
    }
    if (!pending) {
      for (let r = 0; r < H; r++) if (rowDirty[r]) { pending = true; break; }
      if (!pending) for (let c = 0; c < W; c++) if (colDirty[c]) { pending = true; break; }
    }
    if (!pending) return true;
  }
}

function verify(grid: Grid, rows: number[][], cols: number[][]): boolean {
  const H = grid.length;
  const W = grid[0].length;
  for (let r = 0; r < H; r++) if (!sameClue(cluesOfLine(grid[r]), rows[r])) return false;
  for (let c = 0; c < W; c++) {
    const col = new Array<number>(H);
    for (let r = 0; r < H; r++) col[r] = grid[r][c];
    if (!sameClue(cluesOfLine(col), cols[c])) return false;
  }
  return true;
}

function pickComponent(grid: Grid): { rows: boolean[]; cols: boolean[] } | null {
  const H = grid.length;
  const W = grid[0].length;
  const parent = new Array<number>(H + W);
  for (let i = 0; i < H + W; i++) parent[i] = i;
  const find = (x: number): number => {
    while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; }
    return x;
  };
  const union = (a: number, b: number): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };
  let anyUnknown = false;
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      if (grid[r][c] === UNKNOWN) { union(r, H + c); anyUnknown = true; }
    }
  }
  if (!anyUnknown) return null;
  const compCells = new Map<number, number>();
  const compRows = new Map<number, number[]>();
  const compCols = new Map<number, number[]>();
  for (let r = 0; r < H; r++) {
    let has = false;
    for (let c = 0; c < W; c++) if (grid[r][c] === UNKNOWN) { has = true; break; }
    if (!has) continue;
    const root = find(r);
    if (!compRows.has(root)) compRows.set(root, []);
    compRows.get(root)!.push(r);
  }
  for (let c = 0; c < W; c++) {
    let has = false;
    for (let r = 0; r < H; r++) if (grid[r][c] === UNKNOWN) { has = true; break; }
    if (!has) continue;
    const root = find(H + c);
    if (!compCols.has(root)) compCols.set(root, []);
    compCols.get(root)!.push(c);
  }
  let bestRoot = -1;
  let bestCount = 1e9;
  for (const [root, rows] of compRows) {
    const cols = compCols.get(root) ?? [];
    let cells = 0;
    for (const r of rows) for (const c of cols) if (grid[r][c] === UNKNOWN) cells++;
    compCells.set(root, cells);
    if (cells < bestCount) { bestCount = cells; bestRoot = root; }
  }
  const rows = new Array<boolean>(H).fill(false);
  const cols = new Array<boolean>(W).fill(false);
  for (const r of compRows.get(bestRoot) ?? []) rows[r] = true;
  for (const c of compCols.get(bestRoot) ?? []) cols[c] = true;
  return { rows, cols };
}

function search(grid: Grid, rows: number[][], cols: number[][], rowDirty: boolean[], colDirty: boolean[], budget: { nodes: number }, depth: number): boolean {
  if (!propagate(grid, rows, cols, rowDirty, colDirty)) return false;
  const H = grid.length;
  const W = grid[0].length;
  let complete = true;
  for (let r = 0; r < H && complete; r++) {
    for (let c = 0; c < W; c++) {
      if (grid[r][c] === UNKNOWN) { complete = false; break; }
    }
  }
  if (complete) return verify(grid, rows, cols);
  const comp = pickComponent(grid);
  if (comp === null) return verify(grid, rows, cols);
  if (budget.nodes <= 0 || depth >= DEPTH_LIMIT) return false;
  budget.nodes--;
  let bestKind = -1;
  let bestIdx = -1;
  let bestCount = PLACEMENT_CAP + 1;
  let bestUnknowns = 1e9;
  let bestClue: number[] = [];
  let bestLine: number[] = [];
  const consider = (kind: number, idx: number, clue: number[], line: number[]): void => {
    let unknowns = 0;
    for (const v of line) if (v === UNKNOWN) unknowns++;
    if (unknowns === 0) return;
    const cnt = countPlacements(clue, line);
    if (cnt > 1 && (cnt < bestCount || (cnt === bestCount && unknowns < bestUnknowns))) {
      bestCount = cnt; bestKind = kind; bestIdx = idx; bestClue = clue; bestLine = line;
      bestUnknowns = unknowns;
    }
  };
  for (let r = 0; r < H; r++) if (comp.rows[r]) consider(0, r, rows[r], grid[r]);
  for (let c = 0; c < W; c++) {
    if (!comp.cols[c]) continue;
    const col = new Array<number>(H);
    for (let r = 0; r < H; r++) col[r] = grid[r][c];
    consider(1, c, cols[c], col);
  }
  if (bestKind < 0) return false;
  if (bestCount <= PLACEMENT_CAP) {
    const placements = enumPlacements(bestClue, bestLine);
    for (const p of placements) {
      const copy = grid.map((row) => row.slice());
      const rd = new Array<boolean>(H).fill(false);
      const cd = new Array<boolean>(W).fill(false);
      if (bestKind === 0) {
        for (let c = 0; c < W; c++) if (copy[bestIdx][c] !== p[c]) cd[c] = true;
        copy[bestIdx] = p.slice();
      } else {
        for (let r = 0; r < H; r++) if (copy[r][bestIdx] !== p[r]) rd[r] = true;
        for (let r = 0; r < H; r++) copy[r][bestIdx] = p[r];
      }
      if (search(copy, rows, cols, rd, cd, budget, depth + 1)) {
        for (let r = 0; r < H; r++) grid[r] = copy[r];
        return true;
      }
      if (budget.nodes <= 0) return false;
    }
    return false;
  }
  const pick = branchCell(bestClue, bestLine);
  let cr = -1;
  let cc = -1;
  if (bestKind === 0) {
    cr = bestIdx;
    cc = pick.index;
  } else {
    cc = bestIdx;
    cr = pick.index;
  }
  const order = pick.frac >= 0.5 ? [FILLED, EMPTY] : [EMPTY, FILLED];
  for (const val of order) {
    const copy = grid.map((row) => row.slice());
    copy[cr][cc] = val;
    const rd = new Array<boolean>(H).fill(false);
    const cd = new Array<boolean>(W).fill(false);
    rd[cr] = true;
    cd[cc] = true;
    if (search(copy, rows, cols, rd, cd, budget, depth + 1)) {
      for (let r = 0; r < H; r++) grid[r] = copy[r];
      return true;
    }
    if (budget.nodes <= 0) return false;
  }
  return false;
}

function probeRound(grid: Grid, rows: number[][], cols: number[][], budget: { probes: number }): { ok: boolean; fixed: number } {
  const H = grid.length;
  const W = grid[0].length;
  let fixed = 0;
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      if (grid[r][c] !== UNKNOWN) continue;
      if (budget.probes <= 0) return { ok: true, fixed };
      budget.probes--;
      const trial = grid.map((row) => row.slice());
      trial[r][c] = FILLED;
      const rd = new Array<boolean>(H).fill(false);
      const cd = new Array<boolean>(W).fill(false);
      rd[r] = true;
      cd[c] = true;
      if (!propagate(trial, rows, cols, rd, cd)) {
        grid[r][c] = EMPTY;
        fixed++;
        const rd2 = new Array<boolean>(H).fill(false);
        const cd2 = new Array<boolean>(W).fill(false);
        rd2[r] = true;
        cd2[c] = true;
        if (!propagate(grid, rows, cols, rd2, cd2)) return { ok: false, fixed };
        continue;
      }
      if (budget.probes <= 0) return { ok: true, fixed };
      budget.probes--;
      const trial2 = grid.map((row) => row.slice());
      trial2[r][c] = EMPTY;
      const rd3 = new Array<boolean>(H).fill(false);
      const cd3 = new Array<boolean>(W).fill(false);
      rd3[r] = true;
      cd3[c] = true;
      if (!propagate(trial2, rows, cols, rd3, cd3)) {
        grid[r][c] = FILLED;
        fixed++;
        const rd4 = new Array<boolean>(H).fill(false);
        const cd4 = new Array<boolean>(W).fill(false);
        rd4[r] = true;
        cd4[c] = true;
        if (!propagate(grid, rows, cols, rd4, cd4)) return { ok: false, fixed };
      }
    }
  }
  return { ok: true, fixed };
}

function solvePuzzle(p: Puzzle, tag: string): string {
  const grid: Grid = [];
  for (let r = 0; r < p.height; r++) grid.push(new Array<number>(p.width).fill(UNKNOWN));
  const budget = { nodes: NODE_BUDGET };
  const rowDirty = new Array<boolean>(p.height).fill(true);
  const colDirty = new Array<boolean>(p.width).fill(true);
  const ok = propagate(grid, p.rows, p.cols, rowDirty, colDirty);
  let solved = false;
  if (ok) {
    const probeBudget = { probes: PROBE_BUDGET };
    for (;;) {
      const res = probeRound(grid, p.rows, p.cols, probeBudget);
      if (!res.ok) break;
      if (res.fixed === 0) break;
      if (probeBudget.probes <= 0) break;
    }
    const rd = new Array<boolean>(p.height).fill(false);
    const cd = new Array<boolean>(p.width).fill(false);
    solved = search(grid, p.rows, p.cols, rd, cd, budget, 0);
  }
  const verified = solved && verify(grid, p.rows, p.cols);
  const lines: string[] = [];
  for (let r = 0; r < p.height; r++) {
    let s = "";
    for (let c = 0; c < p.width; c++) s += grid[r][c] === FILLED ? "#" : ".";
    lines.push(s);
  }
  return lines.join("\n") + "\n";
}

function main(): void {
  const ids = readdirSync(INPUT_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  for (const id of ids) {
    const text = readFileSync(`${INPUT_DIR}/${id}/puzzle.txt`, "utf8");
    const puzzle = parsePuzzle(text);
    const out = solvePuzzle(puzzle, id);
    mkdirSync(`${OUTPUT_DIR}/${id}`, { recursive: true });
    writeFileSync(`${OUTPUT_DIR}/${id}/solution.txt`, out, "utf8");
  }
}

main();
