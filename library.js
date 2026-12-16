const libraryURL = "/api/library?unified"
const libraryKey = "sceneagb-unified-library"
const scopedId = (id) => (exclusive ? "x:" : "m:") + id
let cloud,
  syncTimer,
  batchStarted = 0,
  nextSave = 0,
  sending = false,
  syncText = "Saved on this browser"
function localData(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || "null")
  } catch {
    return null
  }
}
function snapshot() {
  return {
    fav: [...fav],
    history: [...historyList],
    following: [...following],
    collections: collections.map((c) => ({ name: c.name, ids: [...c.ids] })),
  }
}
function restore(data = {}) {
  fav = new Set(data.fav)
  historyList = data.history || []
  following = new Set(data.following)
  collections = (data.collections || []).map((c) => ({ name: c.name, ids: new Set(c.ids) }))
}
function scopedData(data, prefix) {
  const scope = (items) => (items || []).map((id) => prefix + id)
  return {
    fav: scope(data.fav),
    history: scope(data.history),
    following: scope(data.following),
    collections: (data.collections || []).map((c) => ({ name: c.name, ids: scope(c.ids) })),
  }
}
function guestLibrary() {
  const saved = localData(libraryKey)
  if (saved) return saved
  const legacy = localData("sceneagb-library")
  return legacy && scopedData(legacy, "m:")
}
function previousCache() {
  let data = {},
    pending = {}
  let dirty = false
  for (const [key, prefix] of [
    ["sceneagb-library", "m:"],
    ["sceneagb-exclusive-library", "x:"],
  ]) {
    const old = localData(key + ":" + me.id)
    if (old?.owner !== me.id) continue
    data = mergeLibrary({}, data, scopedData(old.data, prefix))
    pending = mergeLibrary({}, pending, scopedData(old.pending || old.data, prefix))
    if (old.pending) dirty = true
  }
  return { data, owner: me.id, rev: -1, ...(dirty ? { pending } : {}) }
}
// Apply only this browser's changes to a more recent remote library.
function mergeLibrary(base, local, remote) {
  function combine(old = [], mine = [], theirs = []) {
    return [
      ...new Set([
        ...mine.filter((x) => !old.includes(x) || theirs.includes(x)),
        ...theirs.filter((x) => !old.includes(x)),
      ]),
    ]
  }
  const names = (d) => (d.collections || []).map((c) => c.name)
  const items = (d, n) => d.collections?.find((c) => c.name === n)?.ids
  return {
    fav: combine(base.fav, local.fav, remote.fav),
    history: combine(base.history, local.history, remote.history),
    following: combine(base.following, local.following, remote.following),
    collections: combine(names(base), names(local), names(remote)).map((name) => ({
      name,
      ids: combine(items(base, name), items(local, name), items(remote, name)),
    })),
  }
}
function statusText(text) {
  syncText = text
  if ($("syncStatus")) $("syncStatus").textContent = text
}
function cacheLibrary() {
  try {
    localStorage.setItem(libraryKey + ":" + me.id, JSON.stringify(cloud))
  } catch {
    say("Could not cache library on this device.")
  }
}
async function loadLibrary() {
  if (!me.loggedIn || !me.id) {
    restore(guestLibrary() || {})
    return
  }
  const cached = localData(libraryKey + ":" + me.id) || previousCache()
  try {
    const res = await fetch(libraryURL, { cache: "no-store" })
    if (!res.ok) throw Error()
    const latest = await res.json()
    if (latest.owner !== me.id) throw Error()
    cloud = cached && cached.rev > latest.rev ? cached : latest
    if (cached?.pending) {
      cloud.pending = mergeLibrary(cached.data, cached.pending, cloud.data)
    }
    restore(cloud.pending || cloud.data)
    cacheLibrary()
    if (cloud.pending) persist()
    else statusText("Synced with Discord · " + me.username)
  } catch {
    cloud = cached || { data: {}, rev: -1, owner: me.id }
    restore(cloud.pending || cloud.data)
    statusText("Sync unavailable · Reload to retry")
  }
}
function persist() {
  if (!cloud) {
    try {
      localStorage.setItem(libraryKey, JSON.stringify(snapshot()))
    } catch {
      say("Browser storage unavailable")
    }
    return
  }
  cloud.pending = snapshot()
  cacheLibrary()
  statusText("Syncing…")
  if (!sending) scheduleSave()
}
function scheduleSave() {
  const now = Date.now()
  if (!batchStarted) batchStarted = now
  clearTimeout(syncTimer)
  // Group rapid changes, without indefinitely delaying an active editor.
  const due = Math.max(nextSave, Math.min(now + 1200, batchStarted + 4000))
  syncTimer = setTimeout(pushLibrary, Math.max(0, due - now))
}
async function pushLibrary() {
  if (!cloud?.pending || sending) return
  clearTimeout(syncTimer)
  batchStarted = 0
  const sent = cloud.pending
  if (JSON.stringify(sent) === JSON.stringify(cloud.data)) {
    delete cloud.pending
    cacheLibrary()
    statusText("Synced with Discord · " + me.username)
    return
  }
  sending = true
  let retry = true
  try {
    const res = await fetch(libraryURL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ owner: me.id, rev: cloud.rev, data: sent }),
      keepalive: JSON.stringify(sent).length < 15000,
    })
    if (res.status === 409) {
      const latest = await res.json()
      if (latest.rev < cloud.rev) throw Error()
      cloud.pending = mergeLibrary(cloud.data, cloud.pending, latest.data)
      cloud.data = latest.data
      cloud.rev = latest.rev
      restore(cloud.pending)
      if (location.hash === "#library") library()
    } else {
      if (!res.ok) throw Error()
      cloud.rev = (await res.json()).rev
      cloud.data = sent
      if (cloud.pending === sent) delete cloud.pending
    }
    cacheLibrary()
    if (!cloud.pending) statusText("Synced with Discord · " + me.username)
  } catch {
    retry = false
    statusText("Sync paused · Reload to retry")
    say(syncText)
  } finally {
    sending = false
    nextSave = Date.now() + 1100
    if (retry && cloud.pending) scheduleSave()
  }
}
function importLibrary() {
  const guest = guestLibrary()
  if (!guest || !cloud) return
  restore(mergeLibrary({}, snapshot(), guest))
  persist()
  library()
}
window.addEventListener("online", () => pushLibrary())
window.addEventListener("pagehide", flushLibrary)
document.addEventListener("visibilitychange", () => {
  if (document.hidden) flushLibrary()
})
function flushLibrary() {
  if (Date.now() >= nextSave) pushLibrary()
}

let refreshingLibrary = false
async function refreshLibrary() {
  if (!cloud || cloud.pending || sending || refreshingLibrary || location.hash !== "#library") return
  refreshingLibrary = true
  try {
    const res = await fetch(libraryURL, { cache: "no-store" })
    if (!res.ok) throw Error()
    const latest = await res.json()
    if (cloud.pending || sending || location.hash !== "#library") return
    if (latest.owner !== me.id) throw Error()
    if (latest.rev > cloud.rev) {
      cloud = latest
      restore(cloud.data)
      cacheLibrary()
      library()
    }
    statusText("Synced with Discord · " + me.username)
  } catch {
    statusText("Sync unavailable · Reload to retry")
  } finally {
    refreshingLibrary = false
  }
}
window.addEventListener("hashchange", refreshLibrary)
window.addEventListener("focus", refreshLibrary)
