// Reads a token for the page: what it contains, and whether to trust it.
import { fromUtf8, utf8 } from './bytes.js'
import { duplicateKey, parseObject } from './json.js'
import { parseKey } from './keys.js'
import { decrypt, getPublicKey, parse, verify } from './paseto.js'

// PASETO dates are RFC 3339 / ISO 8601 with a time zone
const DATE = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/

/** Problems with the exp, nbf and iat claims, as sentences. */
export function timeProblems(claims, now = Date.now()) {
  const problems = []
  for (const name of ['exp', 'nbf', 'iat']) {
    if (!Object.hasOwn(claims, name)) continue
    const value = claims[name]
    const time = typeof value === 'string' && DATE.test(value) ? Date.parse(value) : NaN
    if (Number.isNaN(time)) problems.push(`"${name}" isn't a valid date, such as "2030-01-01T00:00:00+00:00".`)
    else if (name === 'exp' && time <= now) problems.push(`It expired on ${value}.`)
    else if (name === 'nbf' && time > now) problems.push(`It isn't valid until ${value}.`)
    else if (name === 'iat' && time > now) problems.push(`It was issued in the future, on ${value}.`)
  }
  return problems
}

// PASERKs that must never be in a footer. Wrapped and sealed keys are fine.
const SECRET_KEY = /\bk\d+\.(local|secret)(-pw)?\./

function text(bytes) {
  try {
    return fromUtf8(bytes)
  } catch {
    return null
  }
}

/**
 * Returns { level, summary, details, header, purpose, claims, footer, trusted }.
 * `claims` and `footer` are text, or null if they can't be shown. Until
 * `trusted` is true, anyone could have written them.
 */
export function readToken(tokenText, keyText, implicitText, now = Date.now()) {
  const result = checkToken(tokenText, keyText, implicitText, now)
  if (!SECRET_KEY.test(result.footer ?? '')) return result
  // anyone can read the footer, so this matters even if the token isn't verified
  const summary = result.level === 'success' ? `${result.summary}, but don't use it` : result.summary
  const warning = "The footer contains a secret key. Footers aren't encrypted, so anyone with the token can read it."
  return { ...result, level: 'danger', summary, details: [...result.details, warning] }
}

function checkToken(tokenText, keyText, implicitText, now) {
  let token
  try {
    token = parse(tokenText)
  } catch (error) {
    return { level: 'danger', summary: 'Not a valid token', details: [error.message] }
  }
  const { version, purpose } = token
  const result = {
    header: token.h.slice(0, -1),
    purpose,
    claims: purpose === 'public' ? text(token.unverifiedMessage) : null,
    footer: text(token.f),
    trusted: false,
    details: [],
  }
  if (!keyText) {
    result.level = 'secondary'
    result.summary = 'Not verified'
    result.details.push(
      purpose === 'local'
        ? 'Enter the key to decrypt this token.'
        : 'Enter the public key to check who signed this token. Until then, anyone could have written it.',
    )
    return result
  }

  let message
  try {
    const { type, key } = parseKey(keyText, version, purpose === 'local' ? ['local'] : ['public', 'secret'])
    const implicit = utf8(implicitText)
    if (purpose === 'local') message = decrypt(version, key, tokenText, implicit)
    else message = verify(version, type === 'secret' ? getPublicKey(version, key) : key, tokenText, implicit)
  } catch (error) {
    return { ...result, level: 'danger', summary: "Can't use this key", details: [error.message] }
  }
  if (message === null) {
    result.level = 'danger'
    result.summary = purpose === 'local' ? "Can't decrypt this token" : 'Invalid signature'
    result.details.push('The key or the implicit assertion is wrong, or the token was changed.')
    return result
  }

  result.trusted = true
  result.claims = text(message)
  const claims = result.claims === null ? null : parseObject(result.claims)
  const genuine = purpose === 'local' ? 'Decrypted' : 'Signature verified'
  const invalid = []
  if (!claims) invalid.push("The claims aren't a JSON object, which PASETO requires.")
  for (const [name, json] of [['claims', result.claims], ['footer', result.footer]]) {
    const duplicate = json !== null && parseObject(json) ? duplicateKey(json) : null
    if (duplicate !== null) invalid.push(`The ${name} contain${name === 'footer' ? 's' : ''} "${duplicate}" twice, which PASETO doesn't allow.`)
  }
  if (invalid.length) return { ...result, level: 'danger', summary: `${genuine}, but not a valid token`, details: invalid }
  const problems = timeProblems(claims, now)
  if (problems.length) return { ...result, level: 'warning', summary: `${genuine}, but don't accept it`, details: problems }
  return { ...result, level: 'success', summary: genuine }
}
