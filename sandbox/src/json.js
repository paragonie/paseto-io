// JSON.parse() rounds large numbers and silently drops duplicate keys, so use
// it only to check JSON and read single claims. Formatting works on the text.

const TOKENS = /"[^"\\]*(?:\\.[^"\\]*)*"|[{}[\],:]|[^\s{}[\],:"]+/g

/** Parse a JSON object, or return null if it's anything else. */
export function parseObject(text) {
  try {
    const value = JSON.parse(text)
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null
  } catch {
    return null
  }
}

/** Remove whitespace from valid JSON. */
export const minify = (json) => json.match(TOKENS).join('')

// Indenting deeply nested JSON makes it enormous, which could freeze the page.
const MAX_INDENTED_DEPTH = 32

/** Indent valid JSON, or return it unchanged if it's nested very deeply. */
export function pretty(json) {
  const tokens = json.match(TOKENS)
  let depth = 0
  let out = ''
  const newline = () => '\n' + '  '.repeat(depth)
  for (const [i, token] of tokens.entries()) {
    if (token === '{' || token === '[') {
      depth++
      if (depth > MAX_INDENTED_DEPTH) return json
      out += token
      if (!'}]'.includes(tokens[i + 1])) out += newline()
    } else if (token === '}' || token === ']') {
      depth--
      if (!'{['.includes(tokens[i - 1])) out += newline()
      out += token
    } else if (token === ',') {
      out += token + newline()
    } else {
      out += token === ':' ? ': ' : token
    }
  }
  return out
}

/** The first key that appears twice in the same object of valid JSON, or null. */
export function duplicateKey(json) {
  const tokens = json.match(TOKENS)
  const open = []
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (token === '{' || token === '[') open.push(new Set())
    else if (token === '}' || token === ']') open.pop()
    else if (tokens[i + 1] === ':') {
      const key = JSON.parse(token) // "a" and "\u0061" are the same key
      const keys = open[open.length - 1]
      if (keys.has(key)) return key
      keys.add(key)
    }
  }
  return null
}
