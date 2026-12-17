import assert from 'node:assert/strict'
import { createCipheriv } from 'node:crypto'
import { test } from 'node:test'
import { ctr } from '@noble/ciphers/aes.js'
import { p384 } from '@noble/curves/nist.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { utf8 } from '../src/bytes.js'
import { createToken } from '../src/create.js'
import { duplicateKey, minify, parseObject, pretty } from '../src/json.js'
import { parseKey, toPaserk } from '../src/keys.js'
import { encrypt, generateKey, getPublicKey, parse, sign, verify } from '../src/paseto.js'
import { readToken, timeProblems } from '../src/read.js'

const VERSIONS = ['v3', 'v4', 'v5', 'v6']
const NOW = Date.parse('2030-01-01T00:00:00Z')

function example(version, purpose, changes = {}) {
  const secret = generateKey(version, purpose)
  const key = toPaserk(version, purpose === 'local' ? 'local' : 'secret', secret)
  const input = { version, purpose, key, claims: '{"sub": "alice"}', footer: '', implicit: '', ...changes }
  const readKey = purpose === 'local' ? key : toPaserk(version, 'public', getPublicKey(version, secret))
  return { ...input, readKey, token: createToken(input) }
}

for (const version of VERSIONS) {
  for (const purpose of ['local', 'public']) {
    test(`${version}.${purpose} round trip`, () => {
      const t = example(version, purpose, { footer: '{"kid": "1"}', implicit: 'x' })
      const good = readToken(t.token, t.readKey, 'x')
      assert.equal(good.level, 'success')
      assert.equal(good.claims, '{"sub":"alice"}')
      assert.equal(good.footer, '{"kid":"1"}')
      assert.equal(good.trusted, true)

      const other = example(version, purpose).readKey
      for (const [key, implicit] of [[t.readKey, ''], [t.readKey, 'y'], [other, 'x'], ['', 'x']]) {
        const bad = readToken(t.token, key, implicit)
        assert.equal(bad.trusted, false)
        assert.equal(bad.level, key ? 'danger' : 'secondary')
        assert.equal(bad.claims, purpose === 'local' ? null : '{"sub":"alice"}')
        assert.equal(bad.footer, '{"kid":"1"}')
      }
    })
  }
}

test('a key for another version or purpose is refused', () => {
  const v4 = example('v4', 'public')
  const v6 = example('v6', 'public')
  assert.match(readToken(v4.token, v6.readKey, '').details[0], /k6\.public key.*needs k4\.public or k4\.secret/)
  assert.match(readToken(v4.token, example('v4', 'local').key, '').details[0], /k4\.local key/)
  assert.throws(() => parseKey(v4.readKey, 'v4', ['secret']), /k4\.public key/)
})

test('keys as hex, and verifying with the secret key', () => {
  for (const version of VERSIONS) {
    const t = example(version, 'public')
    const { key: secret } = parseKey(t.key, version, ['secret'])
    for (const key of [t.key, bytesToHex(secret), bytesToHex(getPublicKey(version, secret)).toUpperCase()]) {
      assert.equal(readToken(t.token, key, '').level, 'success')
    }
  }
})

test('unusable keys', () => {
  assert.throws(() => parseKey('', 'v4', ['local']), /Enter a k4\.local key/)
  assert.throws(() => parseKey('abcd', 'v4', ['local']), /2 bytes\. v4 needs 32/)
  assert.throws(() => parseKey('k4.local.AAAA', 'v4', ['local']), /must be 32 bytes, not 3/)
  assert.throws(() => parseKey('k4.local.A=', 'v4', ['local']), /base64url/)
  assert.throws(() => parseKey('00'.repeat(48), 'v3', ['secret']), /valid P-384 secret/)
  assert.throws(() => parseKey('02' + 'ff'.repeat(48), 'v3', ['public']), /valid P-384 public/)
  assert.throws(() => parseKey('11'.repeat(64), 'v4', ['secret']), /halves/)
})

test('not a token', () => {
  for (const text of ['hello', 'a.b.c', 'v2.local.AAAA', 'v9.local.AAAA', 'v4.local.', 'v4.local.AAAA', 'v4.local.A.', 'v4.local.A.B.C', 'v4.public.!!!!', 'k4.local.AAAA']) {
    const result = readToken(text, '', '')
    assert.equal(result.level, 'danger', text)
    assert.equal(result.header, undefined)
  }
  assert.match(readToken('v2.local.AAAA', '', '').details[0], /v2 tokens aren't supported/)
})

test('claims PASETO forbids', () => {
  const key = generateKey('v4', 'local')
  const read = (claims, footer = '') => readToken(encrypt('v4', key, utf8(claims), utf8(footer)), bytesToHex(key), '')
  for (const claims of ['', 'hello', '[]', 'null', '1']) assert.match(read(claims).details[0], /JSON object/)
  assert.match(read('{"a":1,"\\u0061":2}').details[0], /claims contain "a" twice/)
  assert.match(read('{}', '{"k":1,"k":2}').details[0], /footer contains "k" twice/)
  assert.equal(read('{}', 'any text').level, 'success')
  const binary = readToken(encrypt('v4', key, new Uint8Array([255])), bytesToHex(key), '')
  assert.deepEqual([binary.level, binary.claims], ['danger', null])
})

test('dates', () => {
  const problems = (claims) => timeProblems(claims, NOW)
  assert.deepEqual(problems({ exp: '2030-01-01T00:00:01+00:00', nbf: '2030-01-01T00:00:00Z', iat: '2029-12-31T20:00:00-04:00' }), [])
  assert.match(problems({ exp: '2030-01-01T00:00:00Z' })[0], /expired/)
  assert.match(problems({ nbf: '2030-01-01T00:00:01Z' })[0], /isn't valid until/)
  assert.match(problems({ iat: '2030-01-01T00:00:01Z' })[0], /future/)
  for (const exp of [1893456000, '2031', '2031-01-01T00:00:00', '2031-99-01T00:00:00Z', null]) {
    assert.match(problems({ exp })[0], /valid date/)
  }
  const expired = example('v4', 'public', { claims: '{"exp":"2020-01-01T00:00:00Z"}' })
  assert.equal(readToken(expired.token, expired.readKey, '').level, 'warning')
})

test('creating tokens', () => {
  for (const claims of ['', '[]', '{', '{"a":1,"a":2}']) assert.throws(() => example('v4', 'local', { claims }))
  assert.throws(() => example('v4', 'local', { footer: '{"a":1,"a":2}' }), /footer/)
  assert.throws(() => example('v4', 'local', { key: '' }), /Enter the key to encrypt/)
  assert.throws(() => example('v4', 'public', { key: '' }), /Enter the secret key to sign/)
})

test('secret keys in the footer', () => {
  const read = (footer) => {
    const t = example('v4', 'local', { footer })
    return readToken(t.token, t.key, '')
  }
  for (const type of ['local', 'secret', 'local-pw']) {
    const t = example('v4', 'public', { footer: `{"k":"k4.${type}.AAAA"}` })
    for (const key of [t.readKey, '', example('v4', 'public').readKey]) {
      const result = readToken(t.token, key, '')
      assert.equal(result.level, 'danger')
      assert.match(result.details.at(-1), /footer contains a secret key/)
    }
  }
  assert.equal(read('{"kid":"k4.lid.AAAA"}').level, 'success')
  assert.equal(read('plain  text').footer, 'plain  text')
})

test('JSON keeps its exact values', () => {
  const json = ' { "big" : 12345678901234567890, "s": "a , \\" {b} : c", "e": {}, "l": [ 1.0, [ ], true ] } '
  assert.equal(minify(json), '{"big":12345678901234567890,"s":"a , \\" {b} : c","e":{},"l":[1.0,[],true]}')
  assert.equal(
    pretty(json),
    '{\n  "big": 12345678901234567890,\n  "s": "a , \\" {b} : c",\n  "e": {},\n  "l": [\n    1.0,\n    [],\n    true\n  ]\n}',
  )
  assert.equal(minify(pretty(json)), minify(json))
  assert.equal(duplicateKey('{"a":{"b":1},"c":[{"b":1},{"b":"b"}],"b":["a","a"]}'), null)
  assert.equal(duplicateKey('[{"x":{"__proto__":1,"__proto__":2}}]'), '__proto__')
  assert.equal(parseObject('[]'), null)
  const deep = `{"a":${'['.repeat(10000)}${']'.repeat(10000)}}`
  assert.equal(pretty(deep), deep)
})

test('a different signature algorithm is never used', () => {
  const t = example('v4', 'public')
  assert.throws(() => verify('v6', new Uint8Array(1312), t.token), /v4\.public token, not v6/)
  assert.throws(() => sign('v6', new Uint8Array(64), utf8('{}')), /32 bytes/)
})

test('v3.public signatures have a low s', () => {
  const secret = generateKey('v3', 'public')
  for (let i = 0; i < 32; i++) {
    const { body } = parse(sign('v3', secret, utf8(`{"n":${i}}`)))
    const s = BigInt(`0x${bytesToHex(body.slice(-48))}`)
    assert.ok(s <= p384.Point.Fn.ORDER / 2n)
  }
})

test('the AES-CTR counter is 128 bits and wraps, as Common.md requires', () => {
  const key = new Uint8Array(32).fill(7)
  const data = new Uint8Array(64)
  for (const start of [0, 8, 12]) {
    const counter = new Uint8Array(16).fill(255, start)
    const expected = createCipheriv('aes-256-ctr', key, counter).update(data)
    assert.equal(bytesToHex(ctr(key, counter).encrypt(data)), expected.toString('hex'))
  }
})
