// SPDX-License-Identifier: MIT

use crate::{Format, BASE64, URI};

const fn reverse_alphabet(alphabet: &[u8; 64], uri: bool) -> [u16; 128] {
    // Invalid characters and padding contribute zero bits in the JS decoder.
    let mut table = [0; 128];
    let mut i = 0;
    while i < alphabet.len() {
        table[alphabet[i] as usize] = i as u16;
        i += 1;
    }
    if uri {
        table[b' ' as usize] = table[b'+' as usize];
    }
    table
}

pub(crate) fn decode(
    input: &[u16],
    format: Format,
    max_len: u32,
) -> Result<Option<Vec<u16>>, &'static str> {
    let source = input.iter().copied();
    let bits = format.bits();
    match format {
        Format::Raw => unpack(source, bits, max_len),
        Format::Utf16 => unpack(source.map(|c| c.wrapping_sub(32)), bits, max_len),
        Format::Base64 | Format::Uri => {
            const BASE: [u16; 128] = reverse_alphabet(BASE64, false);
            const URL: [u16; 128] = reverse_alphabet(URI, true);
            let table = if format == Format::Uri { &URL } else { &BASE };
            let values = source.map(|c| *table.get(c as usize).unwrap_or(&0));
            unpack(values, bits, max_len)
        }
    }
}

struct Reader<I> {
    source: I,
    bits: u32,
    buffer: u64,
    available: u32,
}

impl<I: ExactSizeIterator<Item = u16>> Reader<I> {
    fn read(&mut self, width: u32) -> u32 {
        while self.available < width {
            // JS zero-fills an incomplete final code and checks EOF between codes.
            let Some(unit) = self.source.next() else {
                self.available = width;
                break;
            };
            let reversed = unit.reverse_bits() >> (16 - self.bits);
            self.buffer |= u64::from(reversed) << self.available;
            self.available += self.bits;
        }
        let value = self.buffer & ((1 << width) - 1);
        self.buffer >>= width;
        self.available -= width;
        value as u32
    }
}

fn unpack(
    source: impl ExactSizeIterator<Item = u16>,
    bits: u32,
    max_len: u32,
) -> Result<Option<Vec<u16>>, &'static str> {
    const TOO_LONG: &str = "Invalid string length";
    if source.len() == 0 {
        return Ok(None);
    }
    let capacity = source.len().min(65536);
    let mut reader = Reader {
        source,
        bits,
        buffer: 0,
        available: 0,
    };
    let first = match reader.read(2) {
        0 => reader.read(8),
        1 => reader.read(16),
        2 => return Ok(Some(Vec::new())),
        _ => return Err("No character found"),
    };
    if max_len == 0 {
        return Err(TOO_LONG);
    }
    let mut out = Vec::with_capacity(capacity.min(max_len as usize));
    out.push(first as u16);
    let mut dict = Vec::with_capacity(capacity);
    dict.resize(4, (0u32, 1u32)); // Codes 0..=2 are reserved, 3 is the first literal.
    let mut previous = 0u32;
    while reader.source.len() != 0 || reader.available != 0 {
        let code = reader.read(dict.len().ilog2() + 1) as usize;
        let pos = out.len() as u32;
        match code {
            0 | 1 => {
                if pos == max_len {
                    return Err(TOO_LONG);
                }
                out.push(reader.read(if code == 0 { 8 } else { 16 }) as u16);
                dict.push((pos, 1));
            }
            2 => return Ok(Some(out)),
            _ => {
                // A reference to the next code means the previous phrase plus its first unit.
                let next = code == dict.len();
                let (start, len) = match dict.get(code) {
                    Some(&span) => span,
                    None if next => (previous, pos - previous),
                    None => return Ok(None),
                };
                if len + u32::from(next) > max_len - pos {
                    return Err(TOO_LONG);
                }
                out.extend_from_within(start as usize..(start + len) as usize);
                if next {
                    out.push(out[start as usize]);
                }
            }
        }
        // The previous phrase and the first unit just appended are contiguous.
        dict.push((previous, pos - previous + 1));
        previous = pos;
    }
    Ok(Some(Vec::new()))
}

#[test]
fn limit_applies_to_literals_and_expanded_phrases() {
    // Raw JS encodings of "abc" (three literals) and "aaa" (a next-code reference).
    for input in [[0x2182, 0x30c6, 0x4000].as_slice(), &[0x218a, 0]] {
        assert_eq!(decode(input, Format::Raw, 2), Err("Invalid string length"));
        assert_eq!(decode(input, Format::Raw, 3).unwrap().unwrap().len(), 3);
    }
}
