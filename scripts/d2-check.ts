// The deterministic helper of d2-code-validation (docs/check-engine.md): works out every check line, table row and open item
// from the design extract and the requirement rows with the skill's rules (src/lib/checks/d2.ts). Without a result it prints
// the expected result.md; with one it checks the result line by line. No network, no writes.
// Usage: npx tsx scripts/d2-check.ts <upload.txt> [result.md]
// Exit codes: 0 ok (and no mismatches), 1 mismatches found (listed after MISMATCHES (n)), 2 usage or input error.
import { readFileSync } from 'node:fs'
import { isMainModule } from './is-main.js'
import { runCli } from '../src/lib/checks/d2.js'

export { runCli }

if (isMainModule(import.meta.url, process.argv[1])) {
  const [inFile, resFile] = [process.argv[2], process.argv[3]]
  if (!inFile) {
    console.error('usage: d2-check.ts <upload.txt> [result.md]')
    process.exit(2)
  }
  let a: string
  let b: string | undefined
  try {
    a = readFileSync(inFile, 'utf8')
    b = resFile ? readFileSync(resFile, 'utf8') : undefined
  } catch (e) {
    console.error(`error: cannot read file: ${(e as Error).message}`)
    process.exit(2)
  }
  const r = runCli(a, b)
  if (r.code === 2) console.error(r.out)
  else console.log(r.out.replace(/\n$/, ''))
  process.exit(r.code)
}
