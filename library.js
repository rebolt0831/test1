const libraryURL = "/api/library" + (exclusive ? "?exclusive" : "")
let cloud,
  syncTimer,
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
  const ids = (items) => [...items].map((i) => packs[i].id)
  return {
    fav: ids(fav),
    history: ids(historyList),
    following: [...following].map((i) => groups[i]),
    collections: collections.map((c) => ({ name: c.name, ids: ids(c.ids) })),
  }
}
function restore(data = {}) {
  const indices = (items) =>
    (items || []).map((id) => packs.findIndex((p) => p.id === id)).filter((i) => i >= 0)
  fav = new Set(indices(data.fav))
  historyList = indices(data.history)
  collections = (data.collections || []).map((c) => ({ name: c.name, ids: new Set(indices(c.ids)) }))
  following = new Set((data.following || []).map((g) => groups.indexOf(g)).filter((i) => i >= 0))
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
    collections: [...new Set([...names(local), ...names(remote)])].map((name) => ({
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
    restore(localData(libraryKey) || {})
    return
  }
  const cached = localData(libraryKey + ":" + me.id)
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
  if (!sending && !syncTimer) pushLibrary()
}
async function pushLibrary() {
  if (!cloud?.pending || sending) return
  sending = true
  const sent = cloud.pending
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
    if (retry)
      syncTimer = setTimeout(() => {
        syncTimer = null
        pushLibrary()
      }, 1100)
  }
}
function importLibrary() {
  const guest = localData(libraryKey)
  if (!guest || !cloud) return
  restore(mergeLibrary({}, snapshot(), guest))
  persist()
  library()
}
window.addEventListener("online", () => pushLibrary())

async function refreshLibrary() {
  if (!cloud || cloud.pending || sending || location.hash !== "#library") return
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
  }
}
window.addEventListener("hashchange", refreshLibrary)
window.addEventListener("focus", refreshLibrary)
