/**
 * Accounts from the command line. Most commands print a one-time link, and the person sets the
 * password themselves.
 *
 *   bash accounts.sh admin you@example.com           first platform administrator
 *   bash accounts.sh admin name --password           …with a login name; asks for the password here
 *   bash accounts.sh shop "Shop name" owner@x.kz     new shop
 *   bash accounts.sh shop "Shop name" owner@x.kz --adopt
 *                                                    …and give it the projects made before accounts
 *   bash accounts.sh reset someone@x.kz              new password link
 *   bash accounts.sh list
 *   bash accounts.sh free-old-trials                 take off the trial end a shop got by itself
 *                                                    before shops became free (2026-11-28); once
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { Writable } from 'node:stream'
import {
  createInvite,
  createShop,
  freeAutomaticTrials,
  normalizeEmail,
  normalizeLogin,
  passwordProblem,
  readAccounts,
  rootDataDir,
  setAdminPassword,
  shopDataDir,
} from '../apps/editor/lib/accounts'

const [command, ...rest] = process.argv.slice(2)
const base = (
  process.env.PASCAL_PUBLIC_URL ?? `http://localhost:${process.env.PORT ?? 3002}`
).replace(/\/+$/, '')
const link = (token: string) => `${base}/join/${token}`
function fail(text: string): never {
  console.error(text)
  process.exit(1)
}
function email(value: string | undefined): string {
  return normalizeEmail(value ?? '') ?? fail('That is not an email address.')
}
function free(address: string): string {
  if (readAccounts().users.some((u) => u.email === address))
    fail('This email already has an account. Use: reset')
  return address
}

/** Never as an argument: those stay in the shell's history and in the list of processes. */
function ask(question: string, hidden: boolean): Promise<string> {
  if (!process.stdin.isTTY) fail('Run this in a terminal (ssh -t).')
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() })
  const input = createInterface({
    input: process.stdin,
    output: hidden ? silent : process.stdout,
    terminal: hidden,
  })
  // Only now: the terminal has stopped showing what is typed.
  process.stdout.write(question)
  return new Promise((resolve) => {
    let answered = false
    input.once('line', (line) => {
      answered = true
      input.close()
      if (hidden) process.stdout.write('\n')
      resolve(line)
    })
    input.once('close', () => answered || fail('\nNothing changed.'))
  })
}

if (command === 'admin' && rest.includes('--password')) {
  const login =
    normalizeLogin(rest.find((word) => word !== '--password') ?? '') ??
    fail('A login is an email, or 3 to 40 Latin letters and digits.')
  const password = await ask(`Password for ${login}: `, true)
  if (password.length < 6 || password.length > 200) fail('6 to 200 characters. Nothing changed.')
  if (password !== (await ask('Once more: ', true))) fail('They differ. Nothing changed.')
  if (passwordProblem(password, login)) {
    console.log(
      'This password is easy to guess. The site is on the open internet, and an administrator can',
    )
    console.log(
      'open, pause and invite into every shop. At least 10 mixed characters are much safer.',
    )
    if ((await ask('Use it anyway? Type yes: ', false)).trim() !== 'yes') fail('Nothing changed.')
  }
  if (!setAdminPassword(login, password)) fail('This login belongs to someone in a shop.')
  console.log(`Administrator ${login} can sign in at ${base}/login`)
} else if (command === 'admin') {
  const address = free(email(rest[0]))
  console.log(
    `Platform administrator ${address}. Open within 7 days:\n${link(createInvite({ shopId: null, role: 'admin', userId: null, email: address }))}`,
  )
} else if (command === 'shop') {
  const [name, address] = rest
  if (!name) fail('Give the shop a name.')
  const owner = free(email(address))
  const shop = createShop(name)
  const target = shopDataDir(shop.id)
  mkdirSync(target, { recursive: true })
  if (rest.includes('--adopt')) {
    for (const entry of readdirSync(rootDataDir()))
      if (
        /^pascal\.db(-wal|-shm)?$/.test(entry) ||
        ['kitchen', 'thumbnails', 'artifacts'].includes(entry)
      ) {
        if (existsSync(join(target, entry))) fail(`${entry} is already there`)
        renameSync(join(rootDataDir(), entry), join(target, entry))
        console.log(`moved ${entry}`)
      }
    // Links already sent to customers belong to nobody yet; without this they would stop working.
    const links = (folder: string, ending: string) =>
      (existsSync(join(rootDataDir(), folder)) ? readdirSync(join(rootDataDir(), folder)) : [])
        .filter((name) => name.endsWith(ending))
        .map((name) => join(rootDataDir(), folder, name))
    for (const file of links('ar', '.shop'))
      if (readFileSync(file, 'utf8').trim() === '') writeFileSync(file, shop.id)
    for (const file of links('proposals', '.json')) {
      const sent = JSON.parse(readFileSync(file, 'utf8')) as { shop: string }
      if (sent.shop === '') writeFileSync(file, JSON.stringify({ ...sent, shop: shop.id }, null, 2))
    }
  }
  console.log(
    `Shop ${shop.name} (${shop.id}). Link for ${owner}, open within 7 days:\n${link(createInvite({ shopId: shop.id, role: 'owner', userId: null, email: owner }))}`,
  )
} else if (command === 'reset') {
  const address = email(rest[0])
  const user = readAccounts().users.find((u) => u.email === address) ?? fail('No such account.')
  console.log(
    link(
      createInvite({ shopId: user.shopId, role: user.role, userId: user.id, email: user.email }),
    ),
  )
} else if (command === 'list') {
  const accounts = readAccounts()
  for (const u of accounts.users.filter((x) => x.role === 'admin'))
    console.log(`admin  ${u.email}${u.disabled ? '  disabled' : ''}`)
  for (const shop of accounts.shops) {
    console.log(
      `shop   ${shop.name}  ${shop.id}${shop.suspended ? '  suspended' : ''}${shop.trialEndsAt ? `  ends ${shop.trialEndsAt.slice(0, 10)}` : ''}`,
    )
    for (const u of accounts.users.filter((x) => x.shopId === shop.id))
      console.log(`       ${u.role}  ${u.email}${u.disabled ? '  disabled' : ''}`)
  }
} else if (command === 'free-old-trials') {
  const freed = freeAutomaticTrials()
  console.log(freed.length ? `No end date any more: ${freed.join(', ')}` : 'Nothing to change.')
} else
  fail(
    'Commands: admin <email> | admin <login> --password | shop <name> <email> [--adopt] | reset <email> | list | free-old-trials',
  )
