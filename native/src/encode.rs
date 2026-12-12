// SPDX-License-Identifier: MIT
use crate::{Format, BASE64, URI};
use hashbrown::HashMap;

// A code is sent low bit first, but each output character is filled high bit
// first. Accumulate whole codes, then reverse one output character at a time.
struct Writer {
    data: Vec<u16>,
    word: u64,
    used: u32,
    bits: u32,
    slots: u32,
}

impl Writer {
    fn push(&mut self, value: u32, width: u32) {
        self.word |= u64::from(value) << self.used;
        self.used += width;
        while self.used >= self.bits {
            self.data
                .push((self.word as u16).reverse_bits() >> (16 - self.bits));
            self.word >>= self.bits;
            self.used -= self.bits;
        }
    }

    fn emit(&mut self, code: u32, literal: Option<u16>) {
        // Count slots visible to the decoder. A new literal consumes a slot
        // in addition to the phrase the decoder adds after every code.
        let width = self.slots.ilog2() + 1;
        if let Some(unit) = literal {
            let wide = unit > 255;
            self.push(u32::from(wide), width);
            self.push(u32::from(unit), if wide { 16 } else { 8 });
            self.slots += 1;
        } else {
            self.push(code, width);
        }
        self.slots += 1;
    }

    fn finish(mut self, format: Format) -> Vec<u16> {
        self.push(2, self.slots.ilog2() + 1);
        // The wire format always flushes a final character, even on a boundary.
        self.push(0, self.bits - self.used);
        match format {
            Format::Raw => {}
            Format::Utf16 => {
                for unit in &mut self.data {
                    *unit += 32;
                }
                self.data.push(32);
            }
            Format::Base64 | Format::Uri => {
                let alphabet = if format == Format::Uri { URI } else { BASE64 };
                for unit in &mut self.data {
                    *unit = u16::from(alphabet[*unit as usize]);
                }
                if format == Format::Base64 {
                    self.data
                        .resize(self.data.len().next_multiple_of(4), b'=' as u16);
                }
            }
        }
        self.data
    }
}

// Most phrases have at most one continuation. Store that edge inline and
// promote branching ASCII prefixes to a row of direct lookups. Each row is
// 512 bytes, so limit this optimization to 4 MiB per call.
const MAX_ROWS: usize = 8192;

#[derive(Clone, Copy)]
enum Children {
    Empty,
    One(u16, u32),
    Row(u32),
}

struct Dictionary {
    latin: [u32; 256],
    wide: HashMap<u16, u32>,
    prefixes: Vec<Children>,
    rows: Vec<[u32; 128]>,
    overflow: HashMap<u64, u32>,
}

impl Dictionary {
    fn new(len: usize) -> Self {
        let mut prefixes = Vec::with_capacity((len / 4).clamp(8, 65536));
        prefixes.resize(3, Children::Empty); // Literal markers 0 and 1, end marker 2.
        Self {
            latin: [0; 256],
            wide: HashMap::new(),
            prefixes,
            rows: Vec::new(),
            overflow: HashMap::new(),
        }
    }

    fn single(&mut self, unit: u16) -> (u32, Option<u16>) {
        let slot = if let Some(slot) = self.latin.get_mut(unit as usize) {
            slot
        } else {
            self.wide.entry(unit).or_default()
        };
        if *slot != 0 {
            return (*slot, None);
        }
        *slot = self.prefixes.len() as u32;
        self.prefixes.push(Children::Empty);
        (*slot, Some(unit))
    }

    fn lookup(&self, prefix: u32, unit: u16) -> u32 {
        match self.prefixes[prefix as usize] {
            Children::Empty => 0,
            Children::One(ch, id) if unit == ch => id,
            Children::Row(row) if unit < 128 => self.rows[row as usize][unit as usize],
            _ => self.overflow.get(&key(prefix, unit)).copied().unwrap_or(0),
        }
    }

    fn insert(&mut self, prefix: u32, unit: u16, phrase: &[u16]) {
        let next = self.prefixes.len() as u32;
        self.prefixes.push(Children::Empty);
        // A plain JavaScript object consumes a code for "__proto__" without
        // ever storing that property. Subsequent code numbers must still match.
        if phrase.len() == 9 && phrase.iter().copied().eq("__proto__".encode_utf16()) {
            return;
        }

        let slot = &mut self.prefixes[prefix as usize];
        match *slot {
            Children::Empty => *slot = Children::One(unit, next),
            Children::One(ch, id) if ch < 128 && unit < 128 && self.rows.len() < MAX_ROWS => {
                let mut row = [0; 128];
                row[ch as usize] = id;
                row[unit as usize] = next;
                *slot = Children::Row(self.rows.len() as u32);
                self.rows.push(row);
            }
            Children::Row(row) if unit < 128 => self.rows[row as usize][unit as usize] = next,
            _ => {
                self.overflow.insert(key(prefix, unit), next);
            }
        }
    }
}

fn key(prefix: u32, unit: u16) -> u64 {
    (u64::from(prefix) << 16) | u64::from(unit)
}

pub(crate) fn encode(input: &[u16], format: Format) -> Vec<u16> {
    let mut writer = Writer {
        data: Vec::with_capacity(input.len() / 4),
        word: 0,
        used: 0,
        bits: format.bits(),
        slots: 2,
    };
    let Some((&first, rest)) = input.split_first() else {
        return writer.finish(format);
    };

    let mut dictionary = Dictionary::new(input.len());
    let (mut code, mut literal) = dictionary.single(first);
    let mut start = 0;
    for (i, &unit) in rest.iter().enumerate() {
        let extension = dictionary.lookup(code, unit);
        if extension != 0 {
            code = extension;
            continue;
        }

        writer.emit(code, literal);
        // A previously unseen unit receives its code before the new phrase.
        let prefix = code;
        (code, literal) = dictionary.single(unit);
        dictionary.insert(prefix, unit, &input[start..i + 2]);
        start = i + 1;
    }
    writer.emit(code, literal);
    writer.finish(format)
}
