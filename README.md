# Nonogram Solver — 2 December 2026

[![make.fun](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/hioraeriska/nonogram-solver-01-run-20261202-v1/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/hioraeriska/nonogram-solver-01-run-20261202-v1/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)

Exact nonogram solver for make.fun: per-line placement DP, iterative
constraint propagation across rows and columns, then backtracking search
(most-constrained line first) with a fixed deterministic work budget.
No clock reads, no randomness — two runs write identical bytes.
