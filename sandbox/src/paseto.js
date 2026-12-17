// PASETO v3 to v6, laid out to be read next to the spec:
// https://github.com/paseto-standard/paseto-spec/tree/master/docs/01-Protocol-Versions
//
// Encrypt, Decrypt, Sign and Verify have the same numbered steps in Version3.md to
// Version6.md. The functions below follow them and use the spec's variable names:
//
//   h  header      n   nonce            Ek  encryption key       t    tag
//   m  message     n2  counter nonce    Ak  authentication key   sig  signature
//   c  ciphertext  f   footer           i   implicit assertion
//
// VERSIONS lists what differs between versions.
import { ctr } from '@noble/ciphers/aes.js'
import { xchacha20 } from '@noble/ciphers/chacha.js'
import { ed25519 } from '@noble/curves/ed25519.js'
import { p384 } from '@noble/curves/nist.js'
import { blake2b } from '@noble/hashes/blake2.js'
import { hkdf } from '@noble/hashes/hkdf.js'
import { hmac } from '@noble/hashes/hmac.js'
import { sha384 } from '@noble/hashes/sha2.js'
import { concatBytes, randomBytes } from '@noble/hashes/utils.js'
import { ml_dsa44, ml_dsa87 } from '@noble/post-quantum/ml-dsa.js'
import { base64url, equal, fromBase64url, utf8 } from './bytes.js'

const EMPTY = new Uint8Array()
const ENCRYPTION = utf8('paseto-encryption-key')
const AUTHENTICATION = utf8('paseto-auth-key-for-aead')

// -- local: v5 works like v3, and v6 like v4 ---------------------------------

const aesHmac = {
  name: 'AES-256-CTR and HMAC-SHA384',
  tagSize: 48,
  splitKey(k, n) {
    const tmp = hkdf(sha384, k, undefined, concatBytes(ENCRYPTION, n), 48)
    const Ak = hkdf(sha384, k, undefined, concatBytes(AUTHENTICATION, n), 48)
    return { Ek: tmp.slice(0, 32), n2: tmp.slice(32), Ak }
  },
  xor: (Ek, n2, data) => ctr(Ek, n2).encrypt(data),
  mac: (Ak, preAuth) => hmac(sha384, Ak, preAuth),
}

const xchachaBlake = {
  name: 'XChaCha20 and BLAKE2b',
  tagSize: 32,
  splitKey(k, n) {
    const tmp = blake2b(concatBytes(ENCRYPTION, n), { key: k, dkLen: 56 })
    const Ak = blake2b(concatBytes(AUTHENTICATION, n), { key: k, dkLen: 32 })
    return { Ek: tmp.slice(0, 32), n2: tmp.slice(32), Ak }
  },
  xor: (Ek, n2, data) => xchacha20(Ek, n2, data),
  mac: (Ak, preAuth) => blake2b(preAuth, { key: Ak, dkLen: 32 }),
}

// -- public --------------------------------------------------------------------

// Deterministic (RFC 6979). Public keys are compressed, and signatures are r || s.
// Signatures always have a low s, because the PHP library rejects a high one. Some
// other libraries make those, so they can still be read here.
const ecdsaP384 = {
  name: 'ECDSA P-384',
  signatureSize: 96,
  signsPublicKey: true,
  generate: () => p384.utils.randomSecretKey(),
  getPublicKey: (secret) => p384.getPublicKey(secret, true),
  sign: (m2, sk) => p384.sign(m2, sk, { lowS: true }),
  verify: (sig, m2, pk) => p384.verify(sig, m2, pk, { lowS: false }),
}

// Secret keys are the 32-byte seed followed by the public key. `zip215: false` is
// noble's stricter verification, from RFC 8032.
const ed25519Keys = {
  name: 'Ed25519',
  signatureSize: 64,
  signsPublicKey: false,
  generate() {
    const seed = ed25519.utils.randomSecretKey()
    return concatBytes(seed, ed25519.getPublicKey(seed))
  },
  getPublicKey: (secret) => ed25519.getPublicKey(secret.slice(0, 32)),
  sign: (m2, sk) => ed25519.sign(m2, sk.slice(0, 32)),
  verify: (sig, m2, pk) => ed25519.verify(sig, m2, pk, { zip215: false }),
}

// Pure ML-DSA with an empty context, which is noble's default. Secret keys are
// 32-byte seeds, and signing is hedged (randomized).
const mlDsa = (name, scheme, signatureSize) => ({
  name,
  signatureSize,
  signsPublicKey: true,
  generate: () => randomBytes(32),
  getPublicKey: (seed) => scheme.keygen(seed).publicKey,
  sign: (m2, seed, options) => scheme.sign(m2, scheme.keygen(seed).secretKey, options),
  verify: (sig, m2, pk) => scheme.verify(sig, m2, pk),
})

export const VERSIONS = {
  v3: { local: aesHmac, public: ecdsaP384, sizes: { local: 32, secret: 48, public: 49 } },
  v4: { local: xchachaBlake, public: ed25519Keys, sizes: { local: 32, secret: 64, public: 32 } },
  v5: { local: aesHmac, public: mlDsa('ML-DSA-87', ml_dsa87, 4627), sizes: { local: 32, secret: 32, public: 2592 } },
  v6: { local: xchachaBlake, public: mlDsa('ML-DSA-44', ml_dsa44, 2420), sizes: { local: 32, secret: 32, public: 1312 } },
}

// -- tokens ----------------------------------------------------------------------

function littleEndian64(number) {
  const bytes = new Uint8Array(8)
  new DataView(bytes.buffer).setUint32(0, number, true)
  return bytes
}

/** Pre-authentication encoding (PAE), from Common.md. */
export function pae(...pieces) {
  return concatBytes(
    littleEndian64(pieces.length),
    ...pieces.flatMap((piece) => [littleEndian64(piece.length), piece]),
  )
}

/** Split a token without checking its key, signature or tag. */
export function parse(token) {
  const parts = token.split('.')
  const [version, purpose, body, footer] = parts
  if (!/^v\d+$/.test(version) || !['local', 'public'].includes(purpose)) {
    throw new Error("This doesn't look like a PASETO token. Tokens start with something like v4.local.")
  }
  if (!Object.hasOwn(VERSIONS, version)) {
    throw new Error(`${version} tokens aren't supported here, only v3 to v6.`)
  }
  if (parts.length > 4 || !body || footer === '') {
    throw new Error('This token is incomplete or has extra parts.')
  }
  const result = { version, purpose, h: `${version}.${purpose}.` }
  try {
    result.body = fromBase64url(body)
    result.f = footer ? fromBase64url(footer) : EMPTY
  } catch {
    throw new Error("This token isn't valid base64url. Was all of it copied?")
  }
  const algorithm = VERSIONS[version][purpose]
  const overhead = purpose === 'local' ? 32 + algorithm.tagSize : algorithm.signatureSize
  if (result.body.length < overhead) {
    throw new Error('This token is too short. Was all of it copied?')
  }
  if (purpose === 'public') result.unverifiedMessage = result.body.slice(0, -overhead)
  return result
}

function build(h, body, f) {
  return h + base64url(body) + (f.length ? `.${base64url(f)}` : '')
}

function parseAs(token, version, purpose) {
  const parsed = parse(token)
  if (parsed.version !== version || parsed.purpose !== purpose) {
    throw new Error(`This is a ${parsed.h.slice(0, -1)} token, not ${version}.${purpose}.`)
  }
  return parsed
}

function checkSize(version, type, key) {
  const size = VERSIONS[version].sizes[type]
  if (key.length !== size) throw new Error(`A ${version} ${type} key must be ${size} bytes, not ${key.length}.`)
}

export function generateKey(version, purpose) {
  return purpose === 'local' ? randomBytes(32) : VERSIONS[version].public.generate()
}

export function getPublicKey(version, secretKey) {
  checkSize(version, 'secret', secretKey)
  return VERSIONS[version].public.getPublicKey(secretKey)
}

/** Encrypt. `n` (step 3) is random, except in tests. */
export function encrypt(version, k, m, f = EMPTY, i = EMPTY, n = randomBytes(32)) {
  const { splitKey, xor, mac } = VERSIONS[version].local
  // 1. Check the key's size (keys.js checks its version and purpose)
  checkSize(version, 'local', k)
  // 2. Set the header
  const h = `${version}.local.`
  // 4. Split the key
  const { Ek, n2, Ak } = splitKey(k, n)
  // 5. Encrypt
  const c = xor(Ek, n2, m)
  // 6. Pack with PAE
  const preAuth = pae(utf8(h), n, c, f, i)
  // 7. Calculate the tag
  const t = mac(Ak, preAuth)
  // 8. Build the token
  return build(h, concatBytes(n, c, t), f)
}

/** Decrypt. Returns the message, or null if the key is wrong or the token was changed. */
export function decrypt(version, k, token, i = EMPTY) {
  const { splitKey, xor, mac, tagSize } = VERSIONS[version].local
  // 1. Check the key's size (keys.js checks its version and purpose)
  checkSize(version, 'local', k)
  // 2 and 3. Check the header. There's no expected footer to compare.
  const { h, body, f } = parseAs(token, version, 'local')
  // 4. Split the payload
  const n = body.slice(0, 32)
  const t = body.slice(-tagSize)
  const c = body.slice(32, -tagSize)
  // 5. Split the key
  const { Ek, n2, Ak } = splitKey(k, n)
  // 6. Pack with PAE
  const preAuth = pae(utf8(h), n, c, f, i)
  // 7. Recalculate the tag
  const t2 = mac(Ak, preAuth)
  // 8. Compare the tags in constant time
  if (!equal(t, t2)) return null
  // 9. Decrypt
  return xor(Ek, n2, c)
}

/** v4 leaves out the public key, because Ed25519 already includes it. */
function packSigned(version, pk, h, m, f, i) {
  return VERSIONS[version].public.signsPublicKey ? pae(pk, utf8(h), m, f, i) : pae(utf8(h), m, f, i)
}

/** Sign. `options` is only for tests. */
export function sign(version, sk, m, f = EMPTY, i = EMPTY, options = undefined) {
  // 1. Check the key's size (keys.js checks its version and purpose)
  const pk = getPublicKey(version, sk)
  // 2. Set the header
  const h = `${version}.public.`
  // 3. Pack with PAE
  const m2 = packSigned(version, pk, h, m, f, i)
  // 4. Sign
  const sig = VERSIONS[version].public.sign(m2, sk, options)
  // 5. Build the token
  return build(h, concatBytes(m, sig), f)
}

/** Verify. Returns the message, or null if the key is wrong or the token was changed. */
export function verify(version, pk, token, i = EMPTY) {
  // 1. Check the key's size (keys.js checks its version and purpose)
  checkSize(version, 'public', pk)
  // 2 and 3. Check the header. There's no expected footer to compare.
  const { h, body, f } = parseAs(token, version, 'public')
  const { signatureSize, verify: isValid } = VERSIONS[version].public
  // 4. Split the payload
  const sig = body.slice(-signatureSize)
  const m = body.slice(0, -signatureSize)
  // 5. Pack with PAE
  const m2 = packSigned(version, pk, h, m, f, i)
  // 6 and 7. Check the signature, and only then return the message
  return isValid(sig, m2, pk) ? m : null
}
