/** Pure helpers for perceptual hashes (shared by the server and unit tests). */

/** Hamming distance between two 16-hex-char hashes. */
export function hamming(a: string, b: string): number {
  let d = 0;
  for (let k = 0; k < Math.min(a.length, b.length); k++) {
    let x = parseInt(a[k]!, 16) ^ parseInt(b[k]!, 16);
    while (x) {
      d += x & 1;
      x >>= 1;
    }
  }
  return d;
}
