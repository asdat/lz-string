# Node.js benchmark

[Codec revision](https://github.com/asdat/lz-string/commit/d001b16e4a2effea5c767459aca0a6fbce83bc20) · [Benchmark source](../native/bench.cjs) · [Tests](../native/parity.cjs)

The benchmark times complete calls from JavaScript, including data conversion, allocation, and the Node-API boundary. It checks every batch against the same expected result outside the timer. Compression must produce identical strings or byte arrays. All decoders receive the same compressed data from npm 1.5.0.

## Results

Apple M4 Pro, macOS arm64, Node.js 22.14.0, npm 11.5.2, Rust 1.92.0 in release mode. Each cell reports milliseconds per call. Speedups divide the JavaScript time by the Rust time.

The table pools all 27 timed samples per implementation from [run 1](run-1.json), [run 2](run-2.json) and [run 3](run-3.json). Each run used a fresh Node process with two warmup rounds and nine timed rounds per case. The last column shows the range of the three per-run median speedups against npm 1.5.0.

A separate [high-load run](busy.json) showed much higher latency across implementations. For example, npm log compression took 140.03 ms. That run is kept separately because the machine was close to saturation. For the three runs above, each process started after a 2.5-second interval with less than 50% overall CPU utilization. Average utilization during each run was about 64%, 61% and 60% respectively. Results depend on input, CPU and competing workloads.

| Source       | Method                            | npm 1.5.0 | JS 2.0 RC |     Rust | vs npm |  vs RC | Range vs npm |
| ------------ | --------------------------------- | --------: | --------: | -------: | -----: | -----: | -----------: |
| short        | compressToBase64                  |  0.003194 |  0.003241 | 0.000555 |  5.75× |  5.84× |   5.63–5.80× |
| short        | decompressFromBase64              |  0.001984 |  0.002033 | 0.000209 |  9.48× |  9.71× |  9.38–10.22× |
| package-lock | compressToBase64                  |    15.830 |    15.736 |    1.694 |  9.35× |  9.29× |   9.01–9.95× |
| package-lock | decompressFromBase64              |     4.801 |     5.042 |    0.520 |  9.22× |  9.69× |   9.11–9.45× |
| package-lock | compress                          |    14.877 |    14.811 |    1.541 |  9.65× |  9.61× |   9.30–9.99× |
| package-lock | decompress                        |     4.460 |     4.421 |    0.453 |  9.85× |  9.76× |  9.36–10.00× |
| package-lock | compressToUTF16                   |    14.750 |    14.975 |    1.568 |  9.40× |  9.55× |   9.35–9.59× |
| package-lock | decompressFromUTF16               |     4.348 |     4.351 |    0.440 |  9.89× |  9.90× |   9.70–9.85× |
| package-lock | compressToEncodedURIComponent     |    16.094 |    15.638 |    1.697 |  9.49× |  9.22× |  9.47–10.04× |
| package-lock | decompressFromEncodedURIComponent |     5.820 |     5.816 |    0.527 | 11.04× | 11.03× | 10.93–11.04× |
| package-lock | compressToUint8Array              |    15.037 |    14.921 |    1.548 |  9.71× |  9.64× |   9.36–9.97× |
| package-lock | decompressFromUint8Array          |     4.981 |     4.871 |    0.482 | 10.34× | 10.11× | 10.11–10.44× |
| logs         | compressToBase64                  |    72.356 |    73.002 |    5.758 | 12.57× | 12.68× | 12.24–13.02× |
| logs         | decompressFromBase64              |    14.192 |    13.971 |    1.360 | 10.44× | 10.27× | 10.05–10.60× |
| noise        | compressToBase64                  |    14.688 |    14.806 |    1.179 | 12.46× | 12.56× | 11.92–13.83× |
| noise        | decompressFromBase64              |    10.485 |    10.476 |    0.511 | 20.53× | 20.51× | 19.97–20.57× |

## Reproduce

```sh
npm ci
npm run build:native
npm run test:native
npm run bench:native
for n in 1 2 3; do node native/bench.cjs --json > "run-$n.json"; done
node benchmarks/summarize.cjs run-1.json run-2.json run-3.json
```

- **npm 1.5.0** is the unmodified [npm package](https://www.npmjs.com/package/lz-string/v/1.5.0), installed under the development alias `lz-string-stable`.
- **JS 2.0 RC** is the production CommonJS bundle built from this checkout, based on [upstream b399c1f](https://github.com/pieroxy/lz-string/commit/b399c1fa7710c8554cc11c00d67a3edfb25f9022). The decoder loop uses `for (;;)` to fix TypeScript return type inference. The JS codec algorithm is unchanged.
- **Rust** uses the package root with `LZ_STRING_BACKEND=rust`. Each method must differ from its JavaScript counterpart. All three implementations run in the same process, rotating the starting implementation each round.

The 23-byte JSON case batches 1,000 calls per sample. Larger cases time a single call per sample. The lockfile is this checkout's real [package-lock.json](../package-lock.json) (202,821 bytes). Logs are 16,384 deterministic synthetic request lines in three locales (1,029,561 bytes). Noise is 131,072 ASCII characters from a fixed-seed pseudorandom byte stream encoded in Base64. Sizes describe the original UTF-8 text. File I/O, fixture creation, module loading and compilation are outside the timer.

## What changed

The [encoder](../native/src/encode.rs) stores a phrase as a prefix code and the next UTF-16 unit. It keeps single continuations inline, uses direct lookup tables for branching ASCII prefixes and a hash map for overflow. The direct tables have a 4 MiB budget per call. Other buffers grow with the data.

The [decoder](../native/src/decode.rs) stores offsets and lengths into its output buffer. Each new phrase spans the previous phrase and the next unit. Both directions process packed bits in groups. The [Node binding](../native/src/lib.rs) passes UTF-16 units without a UTF-8 round trip.

## Additional checks

```sh
npm test -- --run
npm run lint
cargo test --locked --manifest-path native/Cargo.toml
cargo clippy --locked --manifest-path native/Cargo.toml --all-targets -- -D warnings
(cd test && bash test.sh native)
```

The CLI profile checks all five formats against the seven upstream binary fixtures in both directions. The parity suite also covers null and empty input, malformed and truncated streams, byte offsets, odd-length buffers, surrogate code units, wide dictionaries, and fallback when Node disables addons.
