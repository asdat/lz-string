// SPDX-License-Identifier: MIT
mod decode;
mod encode;

use napi::bindgen_prelude::{Uint8Array, Utf16String};
use napi_derive::napi;

pub(crate) const BASE64: &[u8; 64] =
    b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
pub(crate) const URI: &[u8; 64] =
    b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-";

#[napi]
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Format {
    Raw,
    Base64,
    Uri,
    Utf16,
}

impl Format {
    fn bits(self) -> u32 {
        match self {
            Self::Raw => 16,
            Self::Utf16 => 15,
            Self::Base64 | Self::Uri => 6,
        }
    }
}

// Use UTF-16 code units in both directions. Raw compressed streams and JS
// strings can both contain unpaired surrogates, which Rust str cannot represent.
#[napi]
pub fn compress(input: Utf16String, format: Format) -> Utf16String {
    encode::encode(&input, format).into()
}

#[napi]
pub fn compress_bytes(input: Utf16String) -> Uint8Array {
    let words = encode::encode(&input, Format::Raw);
    let bytes: Vec<u8> = words.into_iter().flat_map(u16::to_be_bytes).collect();
    bytes.into()
}

fn decode_string(input: &[u16], format: Format, max_len: u32) -> napi::Result<Option<Utf16String>> {
    decode::decode(input, format, max_len)
        .map(|result| result.map(Utf16String::from))
        .map_err(napi::Error::from_reason)
}

#[napi]
pub fn decompress(
    input: Utf16String,
    format: Format,
    max_len: u32,
) -> napi::Result<Option<Utf16String>> {
    decode_string(&input, format, max_len)
}

#[napi]
pub fn decompress_bytes(input: &[u8], max_len: u32) -> napi::Result<Option<Utf16String>> {
    let words: Vec<u16> = input
        .chunks(2)
        .map(|pair| u16::from_be_bytes([pair[0], pair.get(1).copied().unwrap_or(0)]))
        .collect();
    decode_string(&words, Format::Raw, max_len)
}
