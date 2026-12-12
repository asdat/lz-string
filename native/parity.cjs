// SPDX-License-Identifier: MIT
process.env.LZ_STRING_BACKEND = "rust";

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const test = require("node:test");
const upstream = require("../dist/index.cjs");
const stable = require("lz-string-stable");
const native = require("lz-string");

// Use every UTF-16 code unit twice to exercise dictionary references wider than 16 bits.
const alphabet = Array.from({ length: 65536 }, (_, i) => String.fromCharCode(i)).join("");
const samples = [
    "",
    "\0",
    "\0\xff\u0100\ud800x\udfff\uffff\0",
    "你好 Привет café e\u0301 🚀".repeat(37),
    "__proto__".repeat(512),
    "a".repeat(65536),
    alphabet.repeat(2),
];

function outcome(decode, input) {
    try {
        return decode(input);
    } catch (error) {
        return { name: error.name, message: error.message };
    }
}

for (const mode of ["", "Base64", "UTF16", "EncodedURIComponent", "Uint8Array"]) {
    const encode = mode ? "compressTo" + mode : "compress";
    const decode = mode ? "decompressFrom" + mode : "decompress";

    test(`${mode || "raw"} matches upstream and 1.5.0 in both directions`, async () => {
        const esm = (await import("lz-string")).default;
        assert.notEqual(native[encode], upstream[encode]);
        assert.notEqual(native[decode], upstream[decode]);
        for (const input of samples) {
            const encoded = native[encode](input);
            assert.deepEqual(esm[encode](input), encoded);
            for (const reference of [upstream, stable]) {
                const expected = reference[encode](input);
                assert.deepEqual(encoded, expected);
                assert.equal(native[decode](expected), input);
                assert.equal(esm[decode](expected), input);
                assert.equal(reference[decode](encoded), input);
            }
        }
    });

    test(`${mode || "raw"} preserves null, empty and malformed input behavior`, () => {
        const data = upstream[encode]("a\0b🔧".repeat(10));
        const invalid = mode === "Uint8Array" ? [Uint8Array.of(255, 255)] : ["!?", "\uffff", "====", "zzzz"];
        for (const input of [null, undefined]) {
            assert.deepEqual(native[encode](input), upstream[encode](input));
        }
        for (let i = 0; i < data.length; i++) invalid.push(data.slice(0, i));
        for (const input of [null, undefined, "", ...invalid]) {
            assert.deepEqual(outcome(native[decode], input), outcome(upstream[decode], input));
        }
    });
}

test("byte decoding honors offsets and zero-pads odd lengths", () => {
    const data = upstream.compressToUint8Array("offset\0🚀");
    const buffer = Buffer.alloc(data.length + 4, 255);
    buffer.set(data, 3);
    for (const length of [data.length - 1, data.length]) {
        const view = buffer.subarray(3, 3 + length);
        assert.equal(native.decompressFromUint8Array(view), "offset\0🚀");
    }
});

test("URI decoding accepts spaces in place of plus signs", () => {
    const text = alphabet.slice(0, 256);
    const uri = upstream.compressToEncodedURIComponent(text);
    assert.ok(uri.includes("+"));
    assert.equal(native.decompressFromEncodedURIComponent(uri.replaceAll("+", " ")), text);
});

test("the JavaScript backend works with native addons disabled", () => {
    const check = `
        const lz = require("lz-string");
        require("node:assert/strict").equal(lz.decompress(lz.compress("hello")), "hello");
    `;
    execFileSync(process.execPath, ["--no-addons", "-e", check], {
        cwd: __dirname,
        env: { ...process.env, LZ_STRING_BACKEND: "js" },
    });
});

test("mixed Unicode branches and dictionary width changes preserve the stream", () => {
    let seed = 0x7d915abb;
    const units = "abc__proto__\u0000\xff\u0100\ud800\udfff\u4e2d";
    for (let bits = 1; bits <= 18; bits++) {
        const input = Array.from({ length: (1 << bits) - 1 }, () => {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            return units[(seed >>> 8) % units.length];
        }).join("");
        const bytes = upstream.compressToBase64(input);
        assert.equal(native.compressToBase64(input), bytes);
        assert.equal(native.decompressFromBase64(bytes), input);
    }
});

test("automatic selection falls back when addons are disabled, strict selection fails", () => {
    const run = (backend) =>
        execFileSync(process.execPath, ["--no-addons", "-e", 'require("lz-string")'], {
            cwd: __dirname,
            env: { ...process.env, LZ_STRING_BACKEND: backend },
            stdio: "pipe",
        });
    run("auto");
    assert.throws(() => run("rust"), /ERR_DLOPEN_DISABLED/);
});
