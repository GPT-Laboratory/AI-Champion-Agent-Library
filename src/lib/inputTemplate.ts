// The empty input template of an agent (docs/tryitout-example.md, "Input template"): its example input's layout without
// the example's data, for a visitor to fill in with their own. Derived from the example file, so it always matches it:
// - `## SECTION` headings and blank lines are kept;
// - each section's header row (the first line with `,` or ` | ` between columns) is kept, its data rows are dropped;
// - settings before the header row (`key: value`, `key=value`) keep their key with an empty value;
// - numbered lines (`rules:1: text`) keep the first id with an empty text, to show the format;
// - the example's `#` notes (SYNTHETIC SAMPLE ...) are replaced by one note on how to fill the template in.
// Pure and client-safe: the panel builds the download in the browser.

export const TEMPLATE_NOTE =
  '# INPUT TEMPLATE - one line per row under each header, columns separated like the header. Keep the ## section headings. Lines starting with # are notes.'

const HEADING = /^##(?!#)/
const NOTE = /^#(?!#)/
const COLON_SETTING = /^([A-Za-z_][A-Za-z0-9_ ]*):(\s|$)/
const EQUALS_SETTING = /^([A-Za-z_][A-Za-z0-9_.-]*)=/
const NUMBERED = /^([A-Za-z_][A-Za-z0-9_]*):\d+:/
const DELIMITED = /,| \| /

export function inputTemplate(text: string): string {
  const out: string[] = [TEMPLATE_NOTE]
  let headerSeen = false
  let numberedSeen = false
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd()
    if (HEADING.test(line)) {
      out.push(line)
      headerSeen = false
      numberedSeen = false
      continue
    }
    if (NOTE.test(line)) continue
    if (line.trim() === '') {
      if (out[out.length - 1] !== '') out.push('')
      continue
    }
    if (headerSeen) continue // a data row
    const numbered = NUMBERED.exec(line)
    if (numbered) {
      if (!numberedSeen) out.push(`${numbered[1]}:1: `)
      numberedSeen = true
      continue
    }
    const setting = COLON_SETTING.exec(line)
    if (setting) {
      out.push(`${setting[1]}: `)
      continue
    }
    const eq = EQUALS_SETTING.exec(line)
    if (eq) {
      out.push(`${eq[1]}=`)
      continue
    }
    if (DELIMITED.test(line)) {
      out.push(line)
      headerSeen = true
    }
    // Any other line is example text: left out.
  }
  while (out.length > 1 && out[out.length - 1] === '') out.pop()
  // No blank line straight after the note.
  if (out[1] === '') out.splice(1, 1)
  return out.join('\n') + '\n'
}

/** The download name of an agent's input template. */
export function inputTemplateName(agentId: string): string {
  return `${agentId}-input-template.txt`
}
