// Runs the scenarios against a running app.
//
//   node e2e/run.mjs http://localhost:3111              the quick ones
//   node e2e/run.mjs http://localhost:3111 --slow       and the traced pictures (about 12 minutes)
//   node e2e/run.mjs http://localhost:3111 works bim    only these
//
// Needs Google Chrome. Screenshots of what failed go to e2e/out.
import { launch, OUT, session } from './lib.mjs'
import { MANUAL, SLOW, scenarios } from './scenarios.mjs'

const [base, ...rest] = process.argv.slice(2)
if (!base) {
  console.error('Give the address of the running app, e.g. http://localhost:3111')
  process.exit(2)
}
const named = rest.filter((word) => !word.startsWith('--'))
const unknown = named.filter((name) => !scenarios[name])
if (unknown.length > 0) {
  console.error(`No such scenario: ${unknown.join(', ')}. There are: ${Object.keys(scenarios).join(', ')}`)
  process.exit(2)
}
const chosen =
  named.length > 0
    ? named
    : Object.keys(scenarios).filter((name) => !MANUAL.has(name) && (rest.includes('--slow') || !SLOW.has(name)))

const browser = await launch()
const results = []
for (const name of chosen) {
  const started = Date.now()
  const run = await session(browser, name)
  try {
    await scenarios[name]({ ...run, browser }, base.replace(/\/$/, ''))
  } catch (error) {
    run.check('the scenario ran to its end', false, String(error).split('\n')[0])
  }
  const result = await run.finish()
  results.push(result)
  const seconds = Math.round((Date.now() - started) / 1000)
  console.log(`${result.failures.length === 0 ? 'ok  ' : 'FAIL'}  ${name} (${result.checks} checks, ${seconds} s)`)
  for (const failure of result.failures) console.log(`      ${failure}`)
}
await browser.close()
const failed = results.filter((result) => result.failures.length > 0)
const checks = results.reduce((sum, result) => sum + result.checks, 0)
console.log(
  failed.length === 0
    ? `All ${results.length} scenarios passed, ${checks} checks.`
    : `${failed.length} of ${results.length} scenarios failed. Screenshots: ${OUT}`,
)
process.exit(failed.length === 0 ? 0 : 1)
