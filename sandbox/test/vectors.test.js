// Runs the official test vectors, downloaded from a fixed commit.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hexToBytes } from '@noble/hashes/utils.js'
import { fromUtf8, utf8 } from '../src/bytes.js'
import { parseKey, toPaserk } from '../src/keys.js'
import { decrypt, encrypt, getPublicKey, parse, sign, verify } from '../src/paseto.js'

const VECTORS = 'https://raw.githubusercontent.com/paseto-standard/test-vectors/4170fae676d9769b72957fa0231a3c6d865e6dad'

async function load(name) {
  const response = await fetch(`${VECTORS}/${name}.json`)
  if (!response.ok) throw new Error(`Can't download ${response.url}: ${response.status}`)
  const { tests } = await response.json()
  assert.ok(tests.length > 0)
  return tests
}

for (const version of ['v3', 'v4', 'v5', 'v6']) {
  for (const vector of await load(version)) {
    test(`token ${vector.name}`, () => {
      const local = Boolean(vector.key)
      const implicit = utf8(vector['implicit-assertion'])
      const open = () =>
        local
          ? decrypt(version, hexToBytes(vector.key), vector.token, implicit)
          : verify(version, hexToBytes(vector['public-key']), vector.token, implicit)

      if (vector['expect-fail']) {
        let message = null
        try {
          message = open()
        } catch {
          // refused before checking the signature or tag
        }
        assert.equal(message, null)
        return
      }

      assert.equal(fromUtf8(open()), vector.payload ?? '')
      assert.equal(fromUtf8(parse(vector.token).f), vector.footer)

      const message = utf8(vector.payload ?? '')
      const footer = utf8(vector.footer)
      if (local) {
        const token = encrypt(version, hexToBytes(vector.key), message, footer, implicit, hexToBytes(vector.nonce))
        assert.equal(token, vector.token)
        return
      }
      const secretKey = hexToBytes(vector['secret-key'])
      const publicKey = getPublicKey(version, secretKey)
      assert.deepEqual(publicKey, hexToBytes(vector['public-key']))
      const options = version === 'v5' || version === 'v6' ? { extraEntropy: false } : undefined
      const token = sign(version, secretKey, message, footer, implicit, options)
      // these two weren't signed with RFC 6979's deterministic nonces, so ours differ
      if (['3-S-1', '3-S-3'].includes(vector.name)) assert.deepEqual(verify(version, publicKey, token, implicit), message)
      else assert.equal(token, vector.token)
    })
  }

  for (const type of ['local', 'public', 'secret']) {
    for (const vector of await load(`PASERK/k${version.slice(1)}.${type}`)) {
      test(`key ${vector.name}`, (t) => {
        if (vector['expect-fail']) {
          // some of these have no PASERK to read
          if (!vector.paserk) return t.skip('no PASERK')
          assert.throws(() => parseKey(vector.paserk, version, [type]))
          return
        }
        const raw = hexToBytes(vector.key)
        assert.equal(toPaserk(version, type, raw), vector.paserk)
        assert.deepEqual(parseKey(vector.paserk, version, [type]), { type, key: raw })
      })
    }
  }
}
