"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const files = process.argv.slice(2);
if (!files.length) throw new Error("Pass the JSON reports from native/bench.cjs");
const runs = files.map((path) => JSON.parse(readFileSync(path, "utf8")));
const first = runs[0];
for (const run of runs) {
    assert.deepEqual(run.environment, first.environment);
    assert.equal(run.results.length, first.results.length);
}
function median(values) {
    values.sort((a, b) => a - b);
    const mid = Math.floor(values.length / 2);
    return values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
}

console.log("| Source | Method | npm 1.5.0 | JS 2.0 RC | Rust | vs npm | vs RC | Range vs npm |");
console.log("|---|---|---:|---:|---:|---:|---:|---:|");
for (const [index, row] of first.results.entries()) {
    const rows = runs.map((run) => run.results[index]);
    for (const other of rows) {
        for (const field of ["corpus", "sourceBytes", "method", "calls"]) assert.equal(other[field], row[field]);
    }
    const [stable, upstream, rust] = ["stable", "upstream", "rust"].map((name) =>
        median(rows.flatMap((item) => item.samplesMs[name])),
    );
    const times = [stable, upstream, rust].map((ms) => ms.toFixed(row.corpus === "short" ? 6 : 3));
    const rates = [stable, upstream].map((ms) => (ms / rust).toFixed(2) + "×");
    const ratios = rows.map((item) => item.vsStable);
    const range = Math.min(...ratios).toFixed(2) + "–" + Math.max(...ratios).toFixed(2) + "×";
    console.log("| " + [row.corpus, row.method, ...times, ...rates, range].join(" | ") + " |");
}
