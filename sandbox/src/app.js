import { createToken } from './create.js'
import { parseObject, pretty } from './json.js'
import { parseKey, toPaserk } from './keys.js'
import { generateKey, getPublicKey, VERSIONS } from './paseto.js'
import { readToken } from './read.js'

const $ = (id) => document.getElementById(id)
const show = (element, visible) => element.classList.toggle('d-none', !visible)
const compact = (id) => $(id).value.replace(/\s+/g, '') // tokens and keys, which may be wrapped

const version = () => $('version').value
const isLocal = () => $('purpose').value === 'local'

// Which side the user last changed: 'token' fills in the fields, and 'fields'
// creates the token. Changing a key or the implicit assertion repeats the last one.
let source = 'fields'
// Whether the token is out of date, because the fields can't make a new one yet.
let stale = false
// Whether we made the current key, rather than the user entering it.
let generatedKey = false
// The token before the latest change.
let previousToken = ''

// -- display ----------------------------------------------------------------------

// Only ever use textContent and value here: tokens can contain anything,
// including HTML.
function setStatus(level, summary, details = []) {
  const status = $('status')
  const lines = [summary, ...details]
  show($('undo'), stale && compact('token') !== '')
  $('status-box').className = `alert alert-${level}`
  if (status.textContent === lines.join('')) return // don't announce it again
  status.replaceChildren(
    ...lines.map((text, i) => {
      const line = document.createElement(i ? 'div' : 'strong')
      line.textContent = text
      return line
    }),
  )
}

/** Color the token's parts, in a layer behind the text box. */
function showToken() {
  const text = $('token').value
  const dots = [...text.matchAll(/\./g)].map((match) => match.index)
  const bodyStart = dots.length > 1 ? dots[1] + 1 : 0
  const footerStart = dots.length > 2 ? dots[2] : text.length
  const parts = [
    ['header', text.slice(0, bodyStart)],
    ['body', text.slice(bodyStart, footerStart)],
    ['footer', text.slice(footerStart)],
  ]
  $('token-colors').replaceChildren(
    ...parts.map(([name, part]) => {
      const span = document.createElement('span')
      span.className = `token-${name}`
      span.textContent = part
      return span
    }),
    '\n', // a text box shows a final empty line, but a div doesn't
  )
  $('token-colors').scrollTop = $('token').scrollTop
  previousToken = text
  $('token-box').classList.toggle('stale', stale)
  $('copy-token').disabled = stale || !text
  $('token-length').textContent = text ? `${compact('token').length.toLocaleString('en')} characters` : ''
}

function showBadges(trusted) {
  for (const name of ['claims', 'footer']) {
    const badge = $(`${name}-badge`)
    const visible = trusted !== null && $(name).value !== ''
    badge.className = visible ? `badge badge-${trusted ? 'success' : 'secondary'}` : 'd-none'
    badge.textContent = trusted ? 'Verified' : 'Not verified'
  }
}

/** Fill in a field, or lock it with an explanation if there's nothing to edit. */
function setField(id, text, locked = '') {
  $(id).value = text
  $(id).readOnly = locked !== ''
  $(id).placeholder = locked
}

function showKeyFields() {
  $('key-label').textContent = isLocal() ? 'Key' : 'Secret key'
  $('key-hint').textContent = isLocal() ? '' : '(only to sign)'
  show($('public-key-group'), !isLocal())
  $('algorithm').textContent = VERSIONS[version()][$('purpose').value].name
  show($('new-version'), ['v5', 'v6'].includes(version()))
}

// -- token to fields ------------------------------------------------------------------

/** Read the token with whichever key there is. */
const read = () => readToken(compact('token'), compact('key') || (isLocal() ? '' : compact('public-key')), $('implicit').value)

/** Switch to the pasted token's version, keeping a key only if it could fit. */
function matchToken(tokenVersion, tokenPurpose) {
  if (tokenVersion === version() && tokenPurpose === $('purpose').value) return
  const keys = [compact('key'), compact('public-key')]
  const find = (type) => keys.find((key) => key.startsWith(`k${tokenVersion.slice(1)}.${type}.`)) ?? ''
  $('version').value = tokenVersion
  $('purpose').value = tokenPurpose
  $('key').value = find(isLocal() ? 'local' : 'secret')
  $('public-key').value = isLocal() ? '' : find('public')
  derivePublicKey()
  showKeyFields()
}

/** Whether most of the token is new, rather than a few characters being changed. */
function isNewToken() {
  const token = $('token').value
  const shorter = Math.min(token.length, previousToken.length)
  let start = 0
  while (start < shorter && token[start] === previousToken[start]) start++
  let end = 0
  while (end < shorter - start && token.at(-1 - end) === previousToken.at(-1 - end)) end++
  return start + end < token.length * 0.75
}

function fromToken() {
  source = 'token'
  stale = false
  if (!compact('token')) {
    setField('claims', '')
    setField('footer', '')
    setStatus('secondary', 'Paste a token, or choose "New key" to make one.')
    showBadges(null)
    showToken()
    return
  }
  let result = read()
  if (result.header) {
    matchToken(...result.header.split('.'))
    result = read()
    if (!result.trusted && generatedKey && isNewToken()) {
      // our example key was never going to fit someone else's token
      $('key').value = ''
      $('public-key').value = ''
      generatedKey = false
      result = read()
    }
    const { claims, footer } = result
    const encrypted = isLocal() && !result.trusted
    if (claims === null) setField('claims', '', encrypted ? 'Encrypted' : "Can't be shown: not UTF-8 text")
    else setField('claims', parseObject(claims) ? pretty(claims) : claims)
    if (footer === null) setField('footer', '', "Can't be shown: not UTF-8 text")
    else setField('footer', footer, encrypted ? 'None' : '')
  } else {
    setField('claims', '', ' ')
    setField('footer', '', ' ')
  }
  setStatus(result.level, result.summary, result.details)
  showBadges(result.header ? result.trusted : null)
  showToken()
}

// -- fields to token ------------------------------------------------------------------

function fromFields() {
  source = 'fields'
  try {
    $('token').value = createToken({
      version: version(),
      purpose: $('purpose').value,
      key: compact('key'),
      claims: $('claims').value,
      footer: $('footer').value,
      implicit: $('implicit').value,
    })
    stale = false
    const result = read()
    setStatus(result.level, result.summary, result.details)
    showBadges(result.trusted)
  } catch (error) {
    stale = true
    setStatus('warning', "The token doesn't include your changes", [error.message])
    showBadges(null)
  }
  showToken()
}

function derivePublicKey() {
  if (isLocal() || !compact('key')) return
  try {
    const { key } = parseKey(compact('key'), version(), ['secret'])
    $('public-key').value = toPaserk(version(), 'public', getPublicKey(version(), key))
  } catch {
    $('public-key').value = '' // reading or creating the token shows what's wrong
  }
}

const date = (time) => new Date(time).toISOString().replace(/\.\d+Z$/, '+00:00')

/** Make a new key, and a token with it. */
function newKey() {
  $('key').value = toPaserk(version(), isLocal() ? 'local' : 'secret', generateKey(version(), $('purpose').value))
  generatedKey = true
  derivePublicKey()
  showKeyFields()
  if ($('claims').readOnly || !$('claims').value.trim()) {
    const now = Date.now()
    setField('claims', JSON.stringify({ sub: 'alice', iat: date(now), exp: date(now + 3600_000) }, null, 2))
  }
  setField('footer', $('footer').value)
  fromFields()
}

// -- events ------------------------------------------------------------------------

const repeat = () => (source === 'token' ? fromToken() : fromFields())
const on = (id, event, listener) => $(id).addEventListener(event, listener)

on('token', 'input', fromToken)
on('token', 'scroll', () => { $('token-colors').scrollTop = $('token').scrollTop })
on('undo', 'click', () => {
  fromToken()
  $('token').focus()
})
on('claims', 'input', fromFields)
on('footer', 'input', fromFields)
on('implicit', 'input', repeat)
on('version', 'change', newKey)
on('purpose', 'change', newKey)
on('new-key', 'click', newKey)
on('key', 'input', () => {
  generatedKey = false
  derivePublicKey()
  repeat()
})
on('public-key', 'input', () => {
  // it can't be used to sign, so check the current token with it
  generatedKey = false
  $('key').value = ''
  if (stale) fromFields()
  else fromToken()
})

for (const button of document.querySelectorAll('[data-copy]')) {
  button.addEventListener('click', async () => {
    const field = $(button.dataset.copy)
    try {
      await navigator.clipboard.writeText(compact(button.dataset.copy))
      button.textContent = 'Copied'
    } catch {
      field.focus()
      field.select()
      button.textContent = 'Press Ctrl+C or ⌘C'
    }
    setTimeout(() => { button.textContent = 'Copy' }, 1500)
  })
}

// The site's menu button needs Bootstrap's JavaScript, which this page leaves out
// so that no third-party scripts run next to people's keys.
document.querySelector('.navbar-toggler')?.addEventListener('click', (event) => {
  const open = $('navbarSupportedContent').classList.toggle('show')
  event.currentTarget.setAttribute('aria-expanded', open)
})

newKey() // start with an example
show($('sandbox'), true)
