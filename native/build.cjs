"use strict";

const { execFileSync } = require("node:child_process");
const { copyFileSync } = require("node:fs");
const { join } = require("node:path");

const library =
    process.platform === "win32"
        ? "lz_string_node.dll"
        : process.platform === "darwin"
          ? "liblz_string_node.dylib"
          : "liblz_string_node.so";

execFileSync("cargo", ["build", "--release", "--locked", "--target-dir", "target"], {
    cwd: __dirname,
    stdio: "inherit",
});
copyFileSync(join(__dirname, "target", "release", library), join(__dirname, "lz-string.node"));
