"use strict";

const { constants } = require("node:buffer");
const { types } = require("node:util");
const js = require("../dist/index.cjs");

function loadBinding() {
    const backend = process.env.LZ_STRING_BACKEND || "auto";
    if (backend === "js") return;
    if (backend !== "auto" && backend !== "rust") throw new Error("LZ_STRING_BACKEND must be auto, js or rust");
    try {
        return require("./lz-string.node");
    } catch (error) {
        const unavailable = ["MODULE_NOT_FOUND", "ERR_DLOPEN_FAILED", "ERR_DLOPEN_DISABLED"];
        if (backend === "rust" || !unavailable.includes(error.code)) throw error;
    }
}

const binding = loadBinding();
if (!binding) {
    module.exports = js;
} else {
    const { Raw, Base64, Utf16, Uri } = binding.Format;
    const maxLength = constants.MAX_STRING_LENGTH;
    const api = { ...js };

    for (const [suffix, format] of Object.entries({ "": Raw, Base64, "UTF16": Utf16, "EncodedURIComponent": Uri })) {
        const encode = suffix ? "compressTo" + suffix : "compress";
        const decode = suffix ? "decompressFrom" + suffix : "decompress";
        api[encode] = (input) => (typeof input === "string" ? binding.compress(input, format) : js[encode](input));
        api[decode] = (input) =>
            typeof input === "string" ? binding.decompress(input, format, maxLength) : js[decode](input);
    }

    api.compressToUint8Array = (input) =>
        typeof input === "string" ? binding.compressBytes(input) : js.compressToUint8Array(input);
    api.decompressFromUint8Array = (input) => {
        if (!types.isUint8Array(input) || types.isSharedArrayBuffer(input.buffer)) {
            return js.decompressFromUint8Array(input);
        }
        return binding.decompressBytes(input, maxLength);
    };
    module.exports = api;
}
