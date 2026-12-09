// Keys as PASERK (k4.local.…) or hex. See https://github.com/paseto-standard/paserk
import { hexToBytes } from '@noble/hashes/utils.js'
import { base64url, equal, fromBase64url } from './bytes.js'
import { getPublicKey, VERSIONS } from './paseto.js'
import { p384 } from '@noble/curves/nist.js'

export const toPaserk = (version, type, key) => `k${version.slice(1)}.${type}.${base64url(key)}`

const orList = (items) => items.join(' or ')

/**
 * Read a key for `version`, which must be one of `types` ('local', 'secret' or
 * 'public'). The version comes from the token, so a key for another version or
 * purpose is refused. Hex keys don't say what they're for, so only their size can
 * be checked. Returns { type, key }.
 */
export function parseKey(text, version, types) {
  const paserkVersion = `k${version.slice(1)}`
  const expected = orList(types.map((type) => `${paserkVersion}.${type}`))
  const { sizes } = VERSIONS[version]
  let type, key

  const paserk = /^(k\d+)\.([a-z-]+)\.(.*)$/s.exec(text)
  if (paserk) {
    if (paserk[1] !== paserkVersion || !types.includes(paserk[2])) {
      throw new Error(`This is a ${paserk[1]}.${paserk[2]} key. This token needs ${expected}.`)
    }
    type = paserk[2]
    try {
      key = fromBase64url(paserk[3])
    } catch {
      throw new Error("This key isn't valid base64url. Was all of it copied?")
    }
    if (key.length !== sizes[type]) {
      throw new Error(`A ${paserkVersion}.${type} key must be ${sizes[type]} bytes, not ${key.length}.`)
    }
  } else if (/^([0-9a-f]{2})+$/i.test(text)) {
    key = hexToBytes(text)
    type = types.find((candidate) => sizes[candidate] === key.length)
    if (!type) {
      const lengths = orList(types.map((candidate) => `${sizes[candidate]}`))
      throw new Error(`This hex key is ${key.length} bytes. ${version} needs ${lengths} bytes.`)
    }
  } else {
    throw new Error(`Enter a ${expected} key, or the raw key as hex.`)
  }

  checkKey(version, type, key)
  return { type, key }
}

function checkKey(version, type, key) {
  if (version === 'v3' && type !== 'local') {
    const valid = type === 'secret' ? p384.utils.isValidSecretKey(key) : p384.utils.isValidPublicKey(key, true)
    if (!valid) throw new Error(`This isn't a valid P-384 ${type} key.`)
  }
  // an Ed25519 secret key ends with its public key
  if (version === 'v4' && type === 'secret' && !equal(key.slice(32), getPublicKey(version, key))) {
    throw new Error("This key's two halves don't match.")
  }
}
