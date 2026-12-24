import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { runInNewContext } from "node:vm"

const source = readFileSync("site-header.js", "utf8")
const sync = source.slice(source.indexOf("function syncAppearance"), source.indexOf("function showProfile"))
const shared = new Map()
let now = Date.now(), requests = 0, queue = Promise.resolve()
const interval = 30 * 60 * 1000
function tab(id = "1", appearance = {}) {
  const page = { hidden: false, addEventListener(type, fn) { this[type] = fn } }
  const context = {
    document: page, window: page, Date: { now: () => now }, AbortSignal,
    setTimeout(fn, delay) { page.tick = fn; page.delay = delay },
    clearTimeout() {},
    localStorage: { getItem: key => shared.get(key) ?? null, setItem: (k,v) => shared.set(k,v) },
    navigator: { locks: { request(key, fn) { return queue = queue.then(fn) } } },
    async fetch() {
      requests++
      return Response.json({ id, displayName: "name" + requests })
    },
    renderAppearance(target, data) { target.name = data.displayName },
  }
  runInNewContext(sync + ";syncAppearance", context)(page, { id, role:"owner", ...appearance })
  return page
}
const a = tab(), b = tab()
await queue
await new Promise(resolve => setImmediate(resolve))
assert.equal(requests, 1)
assert.equal(a.name, b.name)
assert.equal(JSON.parse([...shared.values()][0]).role, undefined)
now += 10 * 60000
const c = tab()
assert.equal(c.delay, 20 * 60000)
assert.equal(requests, 1)
now += c.delay
c.hidden = true
await Promise.all([a.tick(), b.tick(), c.tick()])
assert.equal(requests, 2)
assert.equal(a.name, "name2")
c.hidden = false
await c.visibilitychange()
assert.equal(c.name, a.name)
assert.equal(c.delay, interval)
assert.equal(requests, 2)
tab("2")
await queue
assert.equal(requests, 3)
const fresh = tab("1", {loginAt: now, displayName: "Signed in again"})
assert.equal(fresh.name, "Signed in again")
assert.equal(fresh.delay, interval)
await a.storage({key:"discord-appearance-1"})
assert.equal(a.name, fresh.name)
assert.equal(requests, 3)
console.log("Shared timer, simultaneous refresh, hidden tab and account isolation passed")
