// Creates a token for the page.
import { utf8 } from './bytes.js'
import { duplicateKey, minify, parseObject } from './json.js'
import { parseKey } from './keys.js'
import { encrypt, sign } from './paseto.js'

/** Returns the token, or throws an Error to show. */
export function createToken({ version, purpose, key: keyText, claims, footer, implicit }) {
  const local = purpose === 'local'
  if (!keyText) throw new Error(`Enter the ${local ? 'key to encrypt' : 'secret key to sign'} your changes.`)
  const { key } = parseKey(keyText, version, [local ? 'local' : 'secret'])
  if (!parseObject(claims)) throw new Error('The claims must be a JSON object, such as {"sub": "alice"}.')
  const footerText = parseObject(footer) ? minify(footer) : footer
  for (const [name, json] of [['claims', claims], ['footer', footerText]]) {
    const duplicate = parseObject(json) ? duplicateKey(json) : null
    if (duplicate !== null) throw new Error(`"${duplicate}" appears twice in the ${name}, which PASETO doesn't allow.`)
  }
  return (local ? encrypt : sign)(version, key, utf8(minify(claims)), utf8(footerText), utf8(implicit))
}
