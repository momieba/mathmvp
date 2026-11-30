/**
 * Splits a LaTeX line at its first top-level `=` so consecutive lines can be aligned at the equals
 * sign like on a blackboard: `3x - 9 = 0` → `["3x - 9", "= 0"]`.
 * Returns `null` when there is no safe split point (no `=`, `=` only inside braces/parentheses,
 * environments with `&`/`\\`/`\begin`, or an empty left side) – the caller then shows the line as is.
 */
export function splitAtEquals(tex: string): [left: string, right: string] | null {
  if (/&|\\\\|\\begin/.test(tex)) return null
  let depth = 0
  for (let i = 0; i < tex.length; i++) {
    const c = tex[i]
    if (c === '\\') {
      i++ // skip the escaped character (e.g. "\{" or the first letter of a command)
      continue
    }
    if (c === '{' || c === '(' || c === '[') depth++
    else if (c === '}' || c === ')' || c === ']') depth = Math.max(0, depth - 1)
    else if (c === '=' && depth === 0) {
      const left = tex.slice(0, i).trim()
      if (!left || /[:<>!]$/.test(left)) return null
      return [left, tex.slice(i).trim()]
    }
  }
  return null
}
