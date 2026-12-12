# lz-string for Node.js with an optional Rust codec

This fork of [pieroxy/lz-string](https://github.com/pieroxy/lz-string) accelerates compression and decompression through Node-API. It keeps the JavaScript API and the LZ-String wire format, including unpaired UTF-16 surrogates.

On an Apple M4 Pro running Node.js 22.14.0, compressing 1.03 MB of generated request logs to Base64 took **5.76 ms** with Rust and **72.36 ms** with npm 1.5.0. These are medians of 27 timed calls per implementation, including the Node-API boundary.

| Base64 workload                     | npm 1.5.0 |    Rust | Speedup |
| ----------------------------------- | --------: | ------: | ------: |
| Compress package-lock.json (203 KB) |  15.83 ms | 1.69 ms |   9.35× |
| Decompress package-lock.json        |   4.80 ms | 0.52 ms |   9.22× |
| Compress generated logs (1.03 MB)   |  72.36 ms | 5.76 ms |  12.57× |
| Decompress generated logs           |  14.19 ms | 1.36 ms |  10.44× |

[All 16 comparisons and raw timings](benchmarks/README.md) · [Rust source](native/src) · [Compatibility tests](native/parity.cjs)

## Build and compare

Use Node.js 22, npm, a recent stable Rust toolchain with Cargo, and a system linker. The recorded build used Rust 1.92.0. Run the following in a fresh checkout.

```sh
git clone https://github.com/asdat/lz-string.git
cd lz-string
npm ci
npm run build:native
npm run test:native
npm run bench:native
```

`npm ci` builds the JavaScript library and CLI through `prepare`. The native build compiles a release addon for the current machine. To use it in another local project, run `npm pack` after building, then install the resulting tarball on the same platform and architecture. The original `npm install lz-string` command installs the upstream package.

```js
const lz = require("lz-string"); // ESM also supports import lz from "lz-string"
const compressed = lz.compressToBase64("Hello, 東京 👋");
console.log(lz.decompressFromBase64(compressed));
```

The Node entry point and CLI load Rust automatically when available. Set `LZ_STRING_BACKEND=rust` before starting Node to require the addon, or `LZ_STRING_BACKEND=js` to force JavaScript. The benchmark requires Rust and fails if the addon cannot load.

| API                                                                     | Implementation                                                 |
| ----------------------------------------------------------------------- | -------------------------------------------------------------- |
| Raw strings, Base64, UTF16, encoded URI components, Uint8Array          | Native compression and decompression for ordinary typed inputs |
| Custom alphabets, callback helpers, file utilities, shared byte buffers | JavaScript                                                     |
| Browser builds, deep imports and direct imports from `dist/`            | Original JavaScript entry points                               |

Calls remain synchronous. Move long jobs to a worker thread if the event loop must stay responsive.

## Upstream project

[![Node.js CI](https://github.com/pieroxy/lz-string/actions/workflows/ci.yml/badge.svg)](https://github.com/pieroxy/lz-string/actions/workflows/ci.yml) ![Version](https://img.shields.io/github/package-json/v/pieroxy/lz-string/master.svg?logo=github) [![npm package](https://img.shields.io/npm/v/lz-string.svg?logo=npm)](https://www.npmjs.com/package/lz-string?logo=npm) ![Downloads](https://img.shields.io/npm/dw/lz-string.svg?logo=npm) [![Documentation](https://img.shields.io/badge/Documentation-blue?logo=readthedocs&logoColor=midnightblue)](http://pieroxy.net/blog/pages/lz-string/index.html)

LZ-based compression algorithm for JavaScript

> [!IMPORTANT]
> The file layout has changed in version 2, this is now a joint `commonjs` / `esmodule` project so modern build tools should be happy with it, but if importing a file directly (such as in a direct javascript project) it is important to use the correct one.

> [!TIP]
> The "old style" minified AMD file is available as `dist/index.umd.js` via various CDNs or package managers.

### Install upstream via [npm](https://www.npmjs.com/package/lz-string)

```shell
$ npm install -g lz-string
$ lz-string input.txt > output.txt
```

## Home page

Home page for this program with examples, documentation and a live demo: http://pieroxy.net/blog/pages/lz-string/index.html

## Command line

If installed globally there is a command line tool available, and a test suite that can use it to show things are working properly. If other langauges build a command line tool that supports the same arguments then the test suite can be run against them too.

```console
$ lz-string -h
Usage: cli [options] [input-file]

Use lz-string to compress or decompress a file

Arguments:
  input-file                  file to process, if no file then read from stdin

Options:
  -V, --version               output the version number
  -d, --decompress            if unset then this will compress
  -e, --encoder <type>        character encoding to use (choices: "base64", "encodeduri", "raw", "uint8array", "utf16", default: "raw")
  -v, --verify                verify before returning (default: true)
  -b, --binary <file>         lz-string binary to use (default: "../native/index.cjs")
  -l, --legacy                use legacy mode where uint8array decompression must be an even length
  -o, --output <output-file>  output file, otherwise write to stdout
  -q, --quiet                 don't print any error messages
  -h, --help                  display help for command
```

## Other languages

This lib has numerous ports to other languages, for server side processing, mostly. Here they are:

> [!CAUTION]
> These are all developed separately, so if you are using two versions to transfer data (such as a client and server version) it is important to check that they are compatible and have identical behaviours on the data!

> [!NOTE]
> Version 1.3.8 of this package had a slight change in the encoding which might impact compatibility.

- **Java:** [by Diogo Duailibe](https://github.com/diogoduailibe/lzstring4j)
- **Java:** [by rufushuang, with base64 support and better performances](https://github.com/rufushuang/lz-string4java)
- **C#:** [by Jawa-the-Hutt](https://github.com/jawa-the-hutt/lz-string-csharp)
- **C#:** [by kreudom, another implementation in C#, more up to date](https://github.com/kreudom/lz-string-csharp)
- **PHP:** [by nullpunkt](https://github.com/nullpunkt/lz-string-php)
- **Python3:** [by eduardtomasek](https://github.com/eduardtomasek/lz-string-python)
- **Another Python:** [by marcel-dancak](https://github.com/marcel-dancak/lz-string-python)
- **Ruby** [by kiwamizamurai](https://github.com/kiwamizamurai/lzstring_ruby)
- ~~**Ruby** [by Altivi](https://github.com/Altivi/lz_string)~~ (only partial support)
- **Go** [I helped a friend to write a Go implementation of the decompression algorithm](https://github.com/pieroxy/lz-string-go)
- **Go** [Austin wrote the decompression part as well](https://github.com/Lazarus/lz-string-go)
- **Go** [by daku10, another implementation supports multiple encoding formats and can be used as a CLI tool](https://github.com/daku10/go-lz-string)
- **Elixir** [by Michael Shapiro](https://github.com/koudelka/elixir-lz-string)
- **C++/QT** [by AmiArt](https://github.com/AmiArt/qt-lzstring)
- **C++** [by Andrey Krasnov, another implementation in C++11](https://github.com/andykras/lz-string-cpp)
- **VB.NET** [by gsemac](https://github.com/gsemac/lz-string-vb)
- **Salesforce Apex** (Java like language): [bilal did the port](https://github.com/bilalfastian/LZ4String)
- **C** [By spirtechfgr](https://github.com/spirtechfgr/lzstring-decs); decompressFromUTF16 only, ASCII text, low RAM usage
- **Kotlin:** [from Zen Liu](https://github.com/ZenLiuCN/lz-string4k)
- **Dart:** [from skipness](https://github.com/skipness/lzstring-dart)
- **Haxe:** [from markknol](https://github.com/markknol/hx-lzstring)
- **Rust:** [from adumbidiot](https://github.com/adumbidiot/lz-str-rs)
