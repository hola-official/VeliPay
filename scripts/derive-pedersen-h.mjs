import { bn254 } from '@noble/curves/bn254.js';
import { sha256 } from '@noble/hashes/sha2.js';

const Point = bn254.G1.Point;
const Fp = bn254.fields.Fp;
const p = Fp.ORDER;

const DOMAIN = new TextEncoder().encode('veilpay/pedersen/H/v1');

function beBytesToBigInt(b) {
  let x = 0n;
  for (const byte of b) x = (x << 8n) | BigInt(byte);
  return x;
}

// Try-and-increment hash to curve: deterministic, and nobody knows log_G(H).
let found = null;
for (let ctr = 0; ctr < 1000; ctr++) {
  const msg = new Uint8Array(DOMAIN.length + 4);
  msg.set(DOMAIN, 0);
  new DataView(msg.buffer).setUint32(DOMAIN.length, ctr, false);
  const x = Fp.create(beBytesToBigInt(sha256(msg)));
  // y^2 = x^3 + 3 on BN254 G1
  const y2 = Fp.add(Fp.mul(Fp.sqr(x), x), Fp.create(3n));
  if (!Fp.isValid(y2)) continue;
  let y;
  try { y = Fp.sqrt(y2); } catch { continue; }
  if (Fp.sqr(y) !== y2) continue;
  // Canonical root: the numerically smaller of y and p-y.
  const yNeg = Fp.neg(y);
  if (yNeg < y) y = yNeg;
  const pt = new Point(x, y, 1n);
  pt.assertValidity();
  found = { ctr, x, y, pt };
  break;
}

if (!found) throw new Error('no point found');

const { ctr, x, y, pt } = found;
const hex = (v) => v.toString(16).padStart(64, '0');
console.log('counter   :', ctr);
console.log('H.x       :', hex(x));
console.log('H.y       :', hex(y));

// BN254 G1 has cofactor 1, so every curve point is already in the prime-order
// subgroup: no cofactor clearing and no subgroup check are needed.
const Fr = bn254.fields.Fr;
console.log('on curve  : ok (assertValidity passed)');
console.log('order·H=0 :', pt.multiplyUnsafe(Fr.ORDER - 1n).add(pt).is0());

// Rust byte-array literals for the contract.
const bytes = (v) => v.toString(16).padStart(64, '0').match(/../g).map(h => '0x' + h);
const fmt = (arr) => {
  const out = [];
  for (let i = 0; i < arr.length; i += 8) out.push('    ' + arr.slice(i, i + 8).join(', ') + ',');
  return out.join('\n');
};
console.log('\n// H.x then H.y, big-endian — the 64-byte BN254 G1 affine encoding.');
console.log('const PEDERSEN_H: [u8; 64] = [');
console.log(fmt([...bytes(x), ...bytes(y)]));
console.log('];');

// Also print the standard generator G for reference.
const G = Point.BASE;
const ga = G.toAffine();
console.log('\nG.x       :', hex(ga.x));
console.log('G.y       :', hex(ga.y));
