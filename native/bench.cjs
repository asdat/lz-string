"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const os = require("node:os");
const { performance } = require("node:perf_hooks");

process.env.LZ_STRING_BACKEND = "rust";
const engines = {
    stable: require("lz-string-stable"),
    upstream: require("../dist/index.cjs"),
    rust: require("lz-string"),
};
const names = Object.keys(engines);
const warmups = 2;
const rounds = 9;
const environment = {
    cpu: os.cpus()[0].model,
    os: `${os.platform()} ${os.release()} ${os.arch()}`,
    node: process.version,
    stable: require("lz-string-stable/package.json").version,
    upstream: require("../package.json").version,
};

function logs() {
    const cities = ["東京", "Kraków", "São Paulo"];
    return Array.from({ length: 16384 }, (_, i) => {
        const status = i % 17 ? 200 : 404;
        return `GET /items/${i} status=${status} took=${i % 113}ms user=${i % 7919} region=${cities[i % 3]}\n`;
    }).join("");
}

function noise() {
    // Fixed-seed xorshift32 produces a reproducible, poorly compressible payload.
    const bytes = Buffer.alloc(96 * 1024);
    let seed = 0x12345678;
    for (let i = 0; i < bytes.length; i++) {
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        bytes[i] = seed & 255;
    }
    return bytes.toString("base64");
}

const results = [];

function measure(corpus, sourceBytes, method, input, expected, calls) {
    assert.notEqual(engines.rust[method], engines.upstream[method], `${method} still uses JavaScript`);
    const samplesMs = { stable: [], upstream: [], rust: [] };
    for (let round = 0; round < warmups + rounds; round++) {
        // Rotate the starting engine so each occupies every position equally often.
        for (let i = 0; i < names.length; i++) {
            const name = names[(i + round) % names.length];
            const engine = engines[name];
            let output;
            const start = performance.now();
            for (let n = 0; n < calls; n++) output = engine[method](input);
            const elapsed = performance.now() - start;
            assert.deepStrictEqual(output, expected, `${name} ${method} mismatch on ${corpus}`);
            if (round >= warmups) samplesMs[name].push(elapsed / calls);
        }
    }
    const medianMs = {};
    for (const name of names) {
        medianMs[name] = [...samplesMs[name]].sort((a, b) => a - b)[Math.floor(rounds / 2)];
    }
    const vsStable = medianMs.stable / medianMs.rust;
    const vsUpstream = medianMs.upstream / medianMs.rust;
    results.push({ corpus, sourceBytes, method, calls, samplesMs, medianMs, vsStable, vsUpstream });
}

function compare(corpus, text, formats, calls = 1) {
    const sourceBytes = Buffer.byteLength(text);
    for (const format of formats) {
        const encode = format ? "compressTo" + format : "compress";
        const decode = format ? "decompressFrom" + format : "decompress";
        // All decoders receive the same precomputed stable output.
        const compressed = engines.stable[encode](text);
        measure(corpus, sourceBytes, encode, text, compressed, calls);
        measure(corpus, sourceBytes, decode, compressed, text, calls);
    }
}

compare("short", '{"id":42,"active":true}', ["Base64"], 1000);
const lock = readFileSync(require.resolve("../package-lock.json"), "utf8");
compare("package-lock", lock, ["Base64", "", "UTF16", "EncodedURIComponent", "Uint8Array"]);
compare("logs", logs(), ["Base64"]);
compare("noise", noise(), ["Base64"]);

if (process.argv.includes("--json")) {
    console.log(JSON.stringify({ environment, warmups, rounds, results }, null, 2));
} else {
    console.log(environment);
    console.log(`Median ms per call (${warmups} warmups, ${rounds} rounds). Speedups compare Rust to each JS version.`);
    console.table(
        results.map(({ corpus, sourceBytes, method, medianMs, vsStable, vsUpstream }) => ({
            corpus,
            sourceBytes,
            method,
            stable: medianMs.stable.toFixed(5),
            upstream: medianMs.upstream.toFixed(5),
            rust: medianMs.rust.toFixed(5),
            vsStable: vsStable.toFixed(2) + "x",
            vsUpstream: vsUpstream.toFixed(2) + "x",
        })),
    );
}
