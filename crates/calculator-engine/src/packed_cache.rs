//! Fast hashing exclusively for engine-produced packed integer memo keys.
//! Keys remain compared in full; hash collisions never combine states.
use std::hash::{BuildHasherDefault, Hasher};
#[derive(Default)]
pub struct PackedHasher(u64);
impl Hasher for PackedHasher {
    fn finish(&self) -> u64 {
        let mut x = self.0;
        x = (x ^ (x >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        x = (x ^ (x >> 27)).wrapping_mul(0x94d049bb133111eb);
        x ^ (x >> 31)
    }
    fn write_u64(&mut self, value: u64) {
        self.0 = value;
    }
    fn write(&mut self, bytes: &[u8]) {
        for byte in bytes {
            self.0 = self.0.wrapping_mul(257).wrapping_add(*byte as u64);
        }
    }
}
pub type PackedCache<T> = std::collections::HashMap<u64, T, BuildHasherDefault<PackedHasher>>;
