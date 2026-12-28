const page = document.body.dataset.page || "archive"
const exclusive = page === "exclusive"
let ready = false
const fields = [
  "Resolution",
  "Storage size",
  "Frame rate",
  "Duration",
  "Videos",
  "Format",
  "Year",
  "Last updated",
]
const statKeys = ["res", "size", "fps", "duration", "videos", "format", "year", "updated"]
function recentlyUpdated(pack) {
  return pack.highlightedAt > Date.now() - 7 * 86400000
}
const $ = (id) => document.getElementById(id),
  app = $("app"),
  modal = $("modal"),
  esc = (s) =>
    String(s)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")

let packs = [],
  categories = [],
  groups = [],
  categoryCards = [],
  trending = [],
  updated = [],
  me = {},
  timer,
  current = 0
let fav = new Set(),
  historyList = [],
  collections = [],
  following = new Set(),
  reports = new Set()
function track(type, pack = "") {
  fetch("/api/track", { method: "POST", body: JSON.stringify({ type, pack }), keepalive: true }).catch(
    () => {},
  )
}
let catalogue, catalogueVersion
function hero(title, label = copy.eyebrow, id = "", body = "") {
  return `<div class="hero intro"><div class="label">${esc(label)}</div><h1 id="${id}">${esc(title)}</h1>${body}</div>`
}
function formatTitle(imgPath) {
  let name = imgPath
    .split("/")
    .pop()
    .replace(/\.(png|jpe?g|gif)$/i, "")
  name = name.replace(/([a-zA-Z ])0$/, "$1")
  name = name.replace(/_/g, " ").trim()
  return name
}

function imgSrc(path) {
  if (!path) return ""
  if (path.startsWith("http")) return path
  if (path.startsWith("images/") || path.startsWith("r2/")) return "/" + path
  return path
}

function isNew(item) {
  return item && item.added && Date.now() - item.added < 7 * 24 * 60 * 60 * 1000
}

function newBadge(item) {
  return isNew(item) ? '<span class="new-badge">NEW</span>' : ""
}

function packTitle(pack) {
  return pack.title && pack.title.trim() ? pack.title.trim() : formatTitle(pack.img)
}

const KEYWORD_TAGS = [
  ["interview", "Interviews"],
  ["podcast", "Podcasts"],
  ["tour", "Eras"],
  ["era", "Eras"],
  ["press", "Press"],
  ["photoshoot", "Photoshoots"],
  ["performance", "Performances"],
  ["vmas", "Performances"],
  ["fallon", "Performances"],
  ["snl", "Performances"],
  ["seth meyers", "Performances"],
  ["quotidien", "Interviews"],
  ["globes", "Awards Shows"],
  ["awards", "Awards Shows"],
  ["music video", "Music Videos"],
  ["movie", "Films"],
]

function guessCategory(title) {
  const lower = title.toLowerCase()
  for (const [kw, tag] of KEYWORD_TAGS) {
    if (lower.includes(kw)) return tag
  }
  return "Other"
}

function packAlso(pack) {
  const adminNames = normCats().map((c) => c.name)
  const primary = packCategory(pack)
  return (pack.also || []).filter((a) => adminNames.includes(a) && a !== primary)
}

function packCategory(pack) {
  const set = pack.category && pack.category.trim() ? pack.category.trim() : ""
  const adminCats = normCats().map((c) => c.name)
  if (adminCats.length > 0) {
    // admin-defined categories are authoritative: no auto-guessing
    return adminCats.includes(set) ? set : "Other"
  }
  return set || guessCategory(packTitle(pack))
}

function normCats() {
  // categories may be strings (old data) or {name, img}
  return categories
    .map((c) =>
      typeof c === "string"
        ? { name: c, img: "", added: 0 }
        : { name: c.name || "", img: c.img || "", added: c.added || 0 },
    )
    .filter((c) => c.name)
}

function categoryData() {
  const order = normCats()
  const map = new Map()
  packs.forEach((p, i) => {
    const cats = [packCategory(p), ...packAlso(p)]
    cats.forEach((c) => {
      if (!map.has(c)) map.set(c, { name: c, count: 0, cover: p.img, latest: 0 })
      const entry = map.get(c)
      entry.count++
      entry.latest = Math.max(entry.latest, p.added || 0, p.highlightedAt || 0)
    })
  })
  const out = []
  order.forEach((c) => {
    if (map.has(c.name)) {
      const entry = map.get(c.name)
      if (c.img) entry.cover = c.img // category's own thumbnail wins
      out.push(entry)
      map.delete(c.name)
    }
  })
  ;[...map.keys()].sort().forEach((c) => {
    out.push(map.get(c))
  })
  // Keep the category indexes used by Browse links in saved order.
  return out
}

function buildCatalogue(data) {
  catalogue = data
  catalogueVersion = data.version

  categories = data.categories || []
  packs = data.packs || []
  const cats = categoryData()
  groups = cats.map((c) => c.name)
  categoryCards = cats.map((c, index) => ({ ...c, index, cover: esc(imgSrc(c.cover)) }))
  packs = packs.map((p, index) => {
    const title = packTitle(p),
      cat = packCategory(p)
    const values = [
      p.res,
      p.size,
      p.fps,
      p.duration,
      p.videos,
      p.format,
      p.year,
      p.updated ? uploadDate.format(new Date(p.updated)) : "",
    ].map((v) => String(v || "").trim())
    const show = values.map(
      (v, i) => !!v && !(p.hidden || []).includes(statKeys[i]),
    )
    if (/^4\s*k$/i.test(values[0])) values[0] = "4K"
    const tags = [...new Set((p.tags || []).map((t) => t.trim().toLowerCase()).filter(Boolean))]
    const years = [
      ...new Set(
        [...tags, ...(show[6] ? [values[6]] : [])].flatMap((t) => t.match(/\b(?:19|20)\d{2}\b/g) || []),
      ),
    ]
    return {
      ...p,
      tags,
      years,
      index,
      title,
      cat,
      cats: [cat, ...packAlso(p)],
      values,
      show,
      img: esc(imgSrc(p.img)),
      id: String(p.id || p.img),
    }
  })
  const legacy = packs.slice()
  packs.sort((a, b) => (b.added || 0) - (a.added || 0)).forEach((p, i) => (p.i = i))
  updated = packs.filter(recentlyUpdated).sort((a, b) => b.highlightedAt - a.highlightedAt)
  const params = new URLSearchParams(location.search)
  if (params.has("pack") || params.has("cat")) {
    const pack = legacy[Number(params.get("pack"))]
    const cat = groups.indexOf(params.get("cat"))
    const hash = params.has("pack")
      ? "#pack/" + encodeURIComponent(pack?.id || "missing")
      : cat < 0
        ? "#browse"
        : "#browse/Newest/" + cat
    history.replaceState(null, "", location.pathname + (location.hash || hash))
  }
}
async function boot() {
  if (exclusive && location.hash === "#library") {
    location.replace("/#library")
    return
  }
  track("visit")
  const get = async (path) => {
    const r = await fetch(path)
    if (!r.ok) throw Error()
    return r.json()
  }
  const weekly = page !== "archive" ? [] : get("/api/trending").catch(() => [])
  me = await window.accountReady
  await contentReady
  if (page === "about") return
  if (exclusive) {
    if (!me.loggedIn) return gate("login")
    try {
      const res = await fetch("/api/exclusive-packs")
      if (!res.ok) return gate(res.status === 401 ? "login" : res.status === 403 ? "role" : "error")
      buildCatalogue(await res.json())
      await loadLibrary()
      ready = true
      refresh()
    } catch {
      gate("error")
    }
    return
  }
  try {
    const data = await get("/api/packs")
    buildCatalogue(data)
    await loadLibrary()
    ready = true
    refresh()
  } catch {
    app.innerHTML =
      '<p>Unable to load the archive. <button onclick="location.reload()">Retry</button></p>'
    return
  }

  const titles = await weekly
  trending = titles.map((t) => packs.find((p) => p.title.slice(0, 120) === t)).filter(Boolean)
  if (trending.length && $("filters")) {
    const sort = $("filters").querySelector("[aria-label=Sort]")
    if (![...sort.options].some((o) => o.value === "Trending"))
      sort.add(new Option("Trending", "Trending"))
    if (location.hash.startsWith("#browse/Trending")) {
      sort.value = "Trending"
      filter()
    }
  }
  if ($("weekly")) {
    $("weekly").outerHTML = section(esc(copy.trending), trending, "Trending")
    setupRows()
  }
}
function say(s, duration = 2450, motion = 1) {
  const toast = $("toast")
  toast.textContent = s
  toast.getAnimations().forEach((a) => a.cancel())
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
    toast.animate(
      [
        { opacity: 0, translate: "0 18px", scale: 0.96 },
        { opacity: 1, translate: "0 0", scale: 1, offset: 0.11 * motion },
        { opacity: 1, translate: "0 0", scale: 1, offset: 1 - 0.16 * motion },
        { opacity: 0, translate: "0 10px", scale: 0.98 },
      ],
      { duration, easing: "linear", fill: "forwards" },
    )
  clearTimeout(timer)
  timer = setTimeout(() => (toast.textContent = ""), duration)
}
function popup(title, html) {
  modal.innerHTML =
    '<div class="split"><h2>' +
    title +
    '</h2><button aria-label="Close" onclick="modal.close()">×</button></div>' +
    html
  modal.showModal()
}
function heart(i) {
  return (
    '<button aria-label="Toggle favourite" aria-pressed="' +
    fav.has(i) +
    '" class="heart ' +
    (fav.has(i) ? "saved" : "") +
    '" data-favourite="' +
    esc(i) +
    '" onclick="toggleFav(this.dataset.favourite)">' +
    `<svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linejoin="round" fill="${fav.has(i) ? "currentColor" : "none"}"><path d="M12 6C8 1 2 4 2 9c0 4.2 4.7 8.2 8.2 10.6 1.2.8 2.4.8 3.6 0C17.3 17.2 22 13.2 22 9c0-5-6-8-10-3Z"/></svg>` +
    "</button>"
  )
}
function toggleFav(i) {
  fav.has(i) ? fav.delete(i) : fav.add(i)
  persist()
  if (location.hash === "#library") library()
  else
    document.querySelectorAll("[data-favourite]").forEach((button) => {
      if (button.dataset.favourite !== i) return
      button.setAttribute("aria-pressed", String(fav.has(i)))
      button.classList.toggle("saved", fav.has(i))
      button.querySelector("svg").setAttribute("fill", fav.has(i) ? "currentColor" : "none")
    })
  say(fav.has(i) ? "Saved to favourites" : "Removed from favourites", 2450, 0.65)
}
const uploadDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Europe/London",
})
function shownUpdate(p) {
  return p.hidden?.includes("updated") ? 0 : Number(p.updated) || 0
}
function newestFirst(a, b) {
  // Match the badge shown on each card, even when a new pack was also highlighted.
  const group = p => recentlyUpdated(p) ? 1 : isNew(p) ? 2 : 0
  const date = p => shownUpdate(p) || p.added || 0
  return group(b) - group(a) || date(b) - date(a)
}
function cardDate(p) {
  const changed = shownUpdate(p)
  const value = changed ? p.updated : p.added
  const date = new Date(Number(value))
  if (!value || !Number.isFinite(date.getTime())) return ""
  return `<time datetime="${date.toISOString()}">${changed ? "Last updated" : "Uploaded"} ${uploadDate.format(date)}</time>`
}
function grid(list, mode = "", row = false, collection = null) {
  return (
    '<div class="grid">' +
    list
      .map((p, n) => {
        const id = p.libraryId || scopedId(p.id)
        const badge =
          mode === "Trending" && row && n < trending.length
            ? "#" + (n + 1)
            : recentlyUpdated(p)
              ? "RECENTLY UPDATED"
              : isNew(p)
                ? "NEW"
                : p.show[0] && p.values[0] === "4K"
                  ? "4K"
                  : ""
        return (
          '<article class="card"><a href="' +
          (p.libraryId?.startsWith("x:") ? "/exclusive/" : "") +
          "#pack/" +
          encodeURIComponent(p.id) +
          (p.libraryId?.startsWith("x:") ? "/library" : "") +
          '"><div class="art"><img loading="lazy" alt="" src="' +
          p.img +
          '"></div>' +
          (badge ? '<span class="badge">' + badge + "</span>" : "") +
          '<span class="title">' +
          esc(p.title) +
          "</span>" +
          cardDate(p) +
          "</a>" +
          heart(id) +
          (collection
            ? `<button class="removePack" data-id="${esc(id)}" aria-label="Remove ${esc(p.title)} from ${esc(collection)}" onclick="removePack(this)">Remove</button>`
            : "") +
          "</article>"
        )
      })
      .join("") +
    "</div>"
  )
}
function setupRows() {
  for (const rail of app.querySelectorAll(".rail:not([data-ready])")) {
    rail.dataset.ready = "true"
    const strip = rail.querySelector(".grid")
    const [prev, next] = rail.querySelectorAll("button")
    const update = () => {
      prev.disabled = strip.scrollLeft < 1
      next.disabled = strip.scrollLeft >= strip.scrollWidth - strip.clientWidth - 1
    }
    const stride = () =>
      strip.firstElementChild.getBoundingClientRect().width + parseFloat(getComputedStyle(strip).columnGap)
    let frame = null, target = 0
    const stop = () => {
      if (frame === null) return
      cancelAnimationFrame(frame)
      frame = null
      strip.style.removeProperty("scroll-snap-type")
    }
    for (const event of ["pointerdown", "wheel", "keydown"])
      strip.addEventListener(event, stop, { passive: true })
    const move = (dir) => {
      const step = stride()
      const count = Math.max(1, Math.round(strip.clientWidth / step))
      const start = strip.scrollLeft
      const index = Math.round((frame === null ? start : target) / step)
      const end = Math.max(0, Math.min(strip.scrollWidth - strip.clientWidth, (index + dir * count) * step))
      if (frame !== null && end === target) return
      if (frame !== null) cancelAnimationFrame(frame)
      target = end
      if (matchMedia("(prefers-reduced-motion: reduce)").matches || Math.abs(end - start) < 1) {
        strip.scrollLeft = end
        stop()
        return
      }
      // Let the eased slide cross card boundaries without snapping mid-frame.
      strip.style.scrollSnapType = "none"
      const duration = 460 + 280 * Math.min(1, Math.abs(end - start) / strip.clientWidth)
      const began = performance.now()
      const slide = now => {
        if (!strip.isConnected) return stop()
        const t = Math.min(1, Math.max(0, (now - began) / duration))
        strip.scrollLeft = start + (end - start) * (1 - Math.cos(Math.PI * t)) / 2
        if (t < 1) frame = requestAnimationFrame(slide)
        else stop()
      }
      frame = requestAnimationFrame(slide)
    }
    prev.onclick = () => move(-1)
    next.onclick = () => move(1)
    if (navigator.maxTouchPoints > 0 || "ontouchstart" in window) {
      strip.dataset.swipe = ""
      let drag = null, blockClick = false
      strip.addEventListener("touchstart", e => {
        stop()
        blockClick = false
        if (e.touches.length !== 1) {
          drag = null
          return
        }
        const { clientX: x, clientY: y } = e.touches[0]
        drag = { x, y, left: strip.scrollLeft, samples: [{ x, time: e.timeStamp }], active: false }
      }, { passive: true })
      strip.addEventListener("touchmove", e => {
        // Leave scrolling to Safari if it has already claimed the gesture.
        if (!drag || e.touches.length !== 1 || !e.cancelable) {
          drag = null
          return
        }
        const { clientX: x, clientY: y } = e.touches[0]
        const dx = drag.x - x
        if (!drag.active) {
          const dy = drag.y - y
          if (Math.max(Math.abs(dx), Math.abs(dy)) < 3) return
          if (Math.abs(dy) > Math.abs(dx)) {
            drag = null
            return
          }
          drag.active = blockClick = true
        }
        e.preventDefault()
        strip.scrollLeft = drag.left + dx
        const samples = drag.samples
        samples.push({ x, time: e.timeStamp })
        while (samples.length > 2 && samples[0].time < e.timeStamp - 90) samples.shift()
      }, { passive: false })
      strip.addEventListener("click", e => {
        if (blockClick && e.detail) {
          e.preventDefault()
          e.stopImmediatePropagation()
        }
      }, true)
      const release = e => {
        if (!drag) return
        const { active, samples } = drag
        drag = null
        if (!active) return
        const first = samples[0], last = samples[samples.length - 1]
        const speed = e.type === "touchcancel" || e.timeStamp - last.time > 80 ? 0 :
          (first.x - last.x) / Math.max(16, e.timeStamp - first.time)
        const start = strip.scrollLeft, step = stride()
        const max = strip.scrollWidth - strip.clientWidth
        const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches
        // Project the flick once, then glide directly to its nearest card.
        const flick = Math.max(0, Math.min(1, (Math.abs(speed) - 0.45) / 1.35))
        const projected = start + (reduced ? 0 : speed * (290 + 140 * flick))
        target = Math.max(0, Math.min(max, Math.round(projected / step) * step))
        const distance = target - start
        if (reduced || Math.abs(distance) < 1) {
          strip.scrollLeft = target
          return
        }
        const duration = Math.min(1280, 245 + Math.abs(distance) / step * 185 + 100 * flick)
        const slope = Math.max(0, Math.min(3, speed * duration / distance))
        const began = performance.now()
        const glide = now => {
          if (!strip.isConnected) return stop()
          const t = Math.min(1, Math.max(0, (now - began) / duration))
          // Carry the release speed into a smooth landing with zero final acceleration.
          const progress = 1 - (1 - t) ** 3 * (1 + (3 - slope) * t)
          strip.scrollLeft = start + distance * progress
          if (t < 1) frame = requestAnimationFrame(glide)
          else stop()
        }
        frame = requestAnimationFrame(glide)
      }
      strip.addEventListener("touchend", release, { passive: true })
      strip.addEventListener("touchcancel", release, { passive: true })
    }
    strip.onscroll = update
    strip.scrollLeft = (history.state?.rows?.[rail.dataset.mode] || 0) * stride()
    update()
    rowObserver.observe(strip)
  }
}
const rowObserver = new ResizeObserver((entries) => {
  for (const { target } of entries) target.onscroll?.()
})
function section(title, list, mode) {
  if (!list.length) return ""
  if (mode === "Trending" || mode === "Newest") {
    let items = list.slice(0, 10)
    if (mode === "Trending" && items.length < 10) {
      items.push(...packs.filter((p) => !items.includes(p)).slice(0, 10 - items.length))
    }
    return `<section class="rail" data-mode="${mode}" aria-label="${title}">
      <div class="split"><h2>${title}</h2><div class="arrows">
      ${["Previous", "Next"].map((dir) => `<button aria-label="${dir} ${title}"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"><path d="m9 5 7 7-7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`).join("")}
      </div></div>${grid(items, mode, true)}</section>`
  }
  return (
    '<section class="packPreview"><div class="split"><h2>' +
    title +
    "</h2>" +
    (mode ? '<a class="plain" href="#browse/' + mode + '">View all →</a>' : "") +
    "</div>" +
    grid(list.slice(0, 6), mode) +
    "</section>"
  )
}
const boosterIcon = '<svg class="boost-gem" aria-hidden="true" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"><path d="M24 3 37 14V34L24 45 11 34V14Z M24 12 30 18V30L24 36 18 30V18Z M18 25 27.5 15.5 M20.5 32.5 30 23 M5 34v6m-3-3h6M43 8v6m-3-3h6"/></svg>'
function gate(mode) {
  const benefits = [
    ["Booster-only scenepacks", '<path d="M3 19V5h7l2 3h9v11zM3 12h18"/>'],
    ["Priority requests", '<path d="M14 2 4 14h7l-1 8 10-12h-7z"/>'],
    ["Early access to scenepacks", '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l4 2"/>'],
    ["Exclusive booster role in Discord", '<path d="M12 3Q16 0 17 4.5Q22 5 20.5 9Q24 12 20.5 15Q22 19 17 19.5Q16 24 12 21Q8 24 7 19.5Q2 19 3.5 15Q0 12 3.5 9Q2 5 7 4.5Q8 0 12 3Z M8 12l3 3 5-6"/>'],
  ]
  const message =
    mode === "login"
      ? "Sign in with Discord to verify your booster status."
      : mode === "role"
        ? copy.boosterInfo
        : "We couldn’t check your access. Please try again."
  const discord = `<a class="joinDiscord" href="${esc(copy.discordUrl)}" target="_blank" rel="noopener">${window.discordIcon} Join Discord</a>`
  app.innerHTML = `${hero(copy.exclusiveTitle, copy.exclusiveLabel)}
  <section class="gate">
    <div class="gate-check">
      ${boosterIcon}
      <div><h2>${esc(copy.boosterTitle)}</h2>
      <p role="status">${esc(message)}</p></div>
      <div class="gate-actions">
        ${mode === "login" ? `<a href="/auth/login?redirect=/exclusive/">${window.discordIcon} Sign in with Discord</a>` : ""}
        ${mode === "error" ? '<button onclick="location.reload()">Try again</button>' : ""}
        ${discord}
        ${mode === "role" ? '<button onclick="location.reload()">Check my role again</button>' : ""}
      </div>
    </div>
    <h3>Perks for boosting</h3>
    <ul>${benefits.map(([name, path]) => `<li>${icon(path)}${name}</li>`).join("")}</ul>
  </section>`
}
function icon(paths) {
  return `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`
}
let openFilters = false
function searchBar(query = "", showFilters = true) {
  return `<form class="archiveSearch" role="search" onsubmit="event.preventDefault();searchArchive(false)">
 ${icon('<circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/>')}
 <input id="query" aria-label="Search scenepacks" type="search" placeholder="search scenepacks…" value="${esc(query)}">
 <button type="button" class="clearSearch" aria-label="Clear search" onclick="clearArchiveSearch()">${icon('<path d="M6 6l12 12M18 6 6 18" stroke-width="3"/>')}</button>
 ${showFilters ? `<button type="button" id="filterToggle" aria-label="Filters" aria-expanded="false" onclick="searchArchive(true)">${icon('<path d="M3 6h7m4 0h7M3 12h2m4 0h12M3 18h11m4 0h3M12 4v4M7 10v4M16 16v4"/>')}<span></span></button>` : ""}
 </form>`
}
function clearArchiveSearch() {
  const input = $("query")
  input.value = ""
  input.dispatchEvent(new Event("input", { bubbles: true }))
  input.focus()
}
function toggleFilters() {
  const button = $("filterToggle")
  const opening = button.getAttribute("aria-expanded") !== "true"
  button.setAttribute("aria-expanded", String(opening))
  $("filters").inert = !opening
}
function clearFilters() {
  $("query").value = ""
  $("filters").dataset.tag = ""
  $("filters").querySelectorAll("select").forEach(select => { select.selectedIndex = 0 })
  filter()
  $("filterToggle").focus({ preventScroll: true })
  toggleFilters()
}
function searchArchive(options) {
  const input = $("query")
  if (!$("filters")) {
    openFilters = options
    location.hash = "browse/Newest//" + encodeURIComponent(input.value)
  } else if (options) {
    toggleFilters()
  } else {
    filter()
    input.blur()
    $("results").scrollIntoView({ block: "start" })
  }
}
let categoryTimer
function renderCategories() {
  clearTimeout(categoryTimer)
  const grid = app.querySelector(".grid.categories")
  if (!grid) return
  const now = Date.now()
  const week = 7 * 86400000
  const fresh = categoryCards.filter(c => c.latest + week > now).sort((a, b) => b.latest - a.latest)
  const rest = categoryCards.filter(c => c.latest + week <= now)
  grid.innerHTML = [...fresh, ...rest].map(({ index, cover, name, count }, position) =>
    `<a href="#browse/Newest/${index}"><div class="art"><img alt="" loading="lazy" src="${cover}"></div>` +
    (position < fresh.length ? '<span class="badge">RECENTLY UPDATED</span>' : "") +
    `<span class="title">${esc(name)}</span><small>${count} pack${count === 1 ? "" : "s"}</small></a>`
  ).join("")
  if (fresh.length) categoryTimer = setTimeout(renderCategories, fresh.at(-1).latest + week - now)
}
function home() {
  app.innerHTML =
    hero(copy.homeTitle, copy.eyebrow, "homeTitle", searchBar("", exclusive)) +
    (exclusive || copy.showTrending === "Hide"
      ? ""
      : trending.length
        ? section(esc(copy.trending), trending, "Trending")
        : '<div id="weekly"></div>') +
    (!exclusive && copy.showRecent === "Hide" ? "" : section(esc(copy.recent), packs, "Newest")) +
    (!exclusive && copy.showCategories === "Hide"
      ? ""
      : '<section><div class="split"><h2>' +
        esc(copy.categoriesTitle) +
        '</h2><a class="plain" href="#browse">All packs →</a></div><div class="grid categories"></div></section>') +
    (!exclusive && copy.showUpdated === "Hide"
      ? ""
      : section(esc(copy.updatedTitle), updated, "Updated"))
  renderCategories()
  setupRows()
  if (exclusive) {
    app.querySelector("h1").textContent = copy.exclusiveTitle
    app.querySelector(".hero .label").textContent = copy.exclusiveLabel
    if (!packs.length)
      app.innerHTML = hero(copy.exclusiveTitle, copy.exclusiveLabel) + "<p>No exclusive packs yet.</p>"
  }
}
function options(arr, v) {
  return arr.map((x) => "<option " + (x === v ? "selected" : "") + ">" + esc(x) + "</option>").join("")
}
function browseTitle() {
  return exclusive ? "Browse exclusive scenepacks" : copy.browseTitle
}
function browse(parts) {
  let [, order, c, q, y, r, size, tag] = parts
  if (exclusive && c?.startsWith("name:")) c = groups.indexOf(c.slice(5))
  if (/^(19|20)\d{2}$/.test(tag)) {
    y = tag
    tag = ""
  }
  if (/^4\s*k$/i.test(r)) r = "4K"
  const years = [...new Set(packs.flatMap((p) => p.years))].sort().reverse()
  app.innerHTML =
    hero(browseTitle(), copy.eyebrow, "archiveTitle", searchBar(q)) +
    '<div id="returnLink"></div><div id="filters" inert><div class="filterClip"><div class="tools" id="filterOptions">' +
    [
      ["Category", ["All scenepacks", ...groups], groups[c]],
      ["Year", ["Year", ...years], y],
      [
        "Quality",
        [
          "Quality",
          ...new Set(
            packs
              .filter((p) => p.show[0])
              .map((p) => p.values[0])
              .filter(Boolean),
          ),
        ],
        r,
      ],
      ["Size", ["Size", "Under 1 GB", "1–5 GB", "Over 5 GB"], size],
      [
        "Sort",
        [
          "Newest",
          "Oldest",
          ...(trending.length ? ["Trending"] : []),
          ...(updated.length ? ["Updated"] : []),
          "A–Z",
        ],
        order,
      ],
    ]
      .map(([label, a, v]) => '<select aria-label="' + label + '">' + options(a, v) + "</select>")
      .join("") +
    '<button onclick="clearFilters()">Clear</button></div></div></div><div id="selectedTag"></div><div id="results"></div>'
  $("filters").dataset.tag = tag || ""
  $("filterToggle").setAttribute("aria-controls", "filterOptions")
  if (openFilters) {
    openFilters = false
    searchArchive(true)
  }
  $("query").oninput = filter
  $("filters").oninput = filter
  filter()
}
function norm(s) {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "")
}
function filter(event) {
  let [c, y, r, s, o] = [...$("filters").querySelectorAll("select")].map((e) => e.value),
    q = $("query").value,
    idx = groups.indexOf(c)
  if (event?.target.getAttribute("aria-label") === "Category" && idx >= 0) {
    history.replaceState({ ...history.state, offset: scrollY }, "")
    history.pushState({ source: $("archiveTitle").textContent }, "", location.href)
  }
  const tag = $("filters").dataset.tag
  const tagged = Boolean(tag)
  const count = [...$("filterOptions").querySelectorAll("select")].filter(
    (el) => el.selectedIndex > 0,
  ).length
  $("filterToggle").querySelector("span").textContent = count || ""
  $("filterToggle").setAttribute("aria-label", count ? "Filters (" + count + ")" : "Filters")
  $("selectedTag").innerHTML = tagged
    ? '<button class="tag" aria-label="Remove tag filter">' + esc(tag) + " ×</button>"
    : ""
  if (tagged)
    $("selectedTag").firstChild.onclick = () => {
      $("filters").dataset.tag = ""
      filter()
    }
  const input = $("query")
  if (input.dataset.category !== c) {
    input.dataset.category = c
    startSearchTypewriter(input, idx < 0 ? packs : packs.filter((p) => p.cats.includes(c)))
  }
  $("archiveTitle").textContent = idx < 0 ? browseTitle() : c
  $("returnLink").innerHTML =
    idx < 0
      ? ""
      : history.state?.source
        ? '<button class="plain" onclick="history.back()">&#8592; Back to ' +
          esc(history.state.source) +
          "</button>"
        : '<a class="plain" href="#browse">&#8592; Back to browse scenepacks</a>'
  history.replaceState(
    history.state,
    "",
    "#browse/" +
      [o, idx < 0 ? "" : idx, q, y, r, s, ...(tagged ? [tag] : [])].map(encodeURIComponent).join("/"),
  )
  let source = o === "Trending" ? trending : o === "Updated" ? updated : packs
  if (o === "Trending" && idx >= 0) {
    const ranked = new Set(trending)
    source = [...trending, ...packs.filter((p) => !ranked.has(p))]
  }
  let list = source.filter((p) => {
    let gb =
      parseFloat(p.values[1].replace(",", ".")) *
      (/MB/i.test(p.values[1]) ? 0.001 : /TB/i.test(p.values[1]) ? 1000 : 1)
    const str = norm(
      [
        p.title,
        ...p.cats,
        ...(p.tags || []),
        p.title
          .split(/\s+/)
          .map((w) => w[0])
          .join(""),
      ].join(" "),
    )
    return (
      q.split(/\s+/).every((w) => str.includes(norm(w))) &&
      (!tagged || p.tags.includes(tag)) &&
      (idx < 0 || p.cats.includes(c)) &&
      (y === "Year" || p.years.includes(y)) &&
      (r === "Quality" || (p.show[0] && r === p.values[0])) &&
      (s === "Size" ||
        (p.show[1] && (s === "Under 1 GB" ? gb < 1 : s === "1–5 GB" ? gb >= 1 && gb <= 5 : gb > 5)))
    )
  })
  if (o === "Newest") list.sort(newestFirst)
  if (o === "Oldest") list.reverse()
  if (o === "A–Z") list.sort((a, b) => a.title.localeCompare(b.title))
  $("results").innerHTML =
    '<div class="split"><span class="muted">' +
    list.length +
    " results</span>" +
    (idx >= 0
      ? '<button onclick="follow(' +
        idx +
        ')">' +
        (following.has(scopedId(groups[idx])) ? "✓ Following" : "Follow category") +
        "</button>"
      : "") +
    "</div>" +
    (list.length ? grid(list, o) : 'No matches. <a class="plain" href="/#requests">Request a pack →</a>')
}
function follow(index) {
  const i = scopedId(groups[index])
  following.has(i) ? following.delete(i) : following.add(i)
  persist()
  filter()
}
function detail(p) {
  if (!p) {
    app.innerHTML = '<p>Scenepack unavailable. <a href="#browse">Browse scenepacks →</a></p>'
    return
  }
  document.title = p.title + " — sceneagb"
  if (lastView !== location.hash) {
    track("view", p.title)
    lastView = location.hash
  }
  current = p.i
  let i = p.i
  const source = history.state?.source
  const activeCat = p.cats.includes(source) ? source : p.cat
  const back =
    exclusive && location.hash.endsWith("/library")
      ? '<a href="/#library" class="plain">← Back to my library</a>'
      : source
        ? '<button class="plain" onclick="history.back()">&#8592; Back to ' + esc(source) + "</button>"
        : '<a href="#home" class="plain">&#8592; Back to home</a>'
  app.innerHTML =
    '<div class="split">' +
    back +
    (me.isAdmin ? '<button onclick="editPack()">⚙ Edit scenepack</button>' : "") +
    "</div>" +
    '<div class="detail"><div><div class="card"><img alt="' +
    esc(p.title) +
    '" src="' +
    p.img +
    '">' +
    (recentlyUpdated(p) ? '<span class="badge">RECENTLY UPDATED</span>' : "") +
    heart(scopedId(p.id)) +
    "</div>" +
    (p.video ? '<video controls muted playsinline src="' + esc(p.video) + '"></video>' : "") +
    '</div><div><div class="packHeading"><a class="label" href="#browse/Newest/' +
    groups.indexOf(activeCat) +
    '">' +
    esc(activeCat) +
    "</a><h1>" +
    esc(p.title) +
    "</h1></div>" +
    '<div class="tagList">' +
    p.tags
      .map(
        (tag) =>
          '<a class="tag" href="#browse/Newest///Year/Quality/Size/' +
          encodeURIComponent(tag) +
          '">' +
          esc(tag) +
          "</a>",
      )
      .join("") +
    "</div>" +
    fields
      .map((k, j) =>
        p.show[j] && p.values[j].trim()
          ? '<div class="field"><span class="muted">' + k + "</span>" + esc(p.values[j]) + "</div>"
          : "",
      )
      .join("") +
    `<div class="tools packActions"><div class="megaAction"><button type="button" onclick="download()">${icon('<path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/>')} Download on MEGA</button></div><button class="share-link" onclick="collect()">${icon('<path d="M5 3h14v18l-7-6-7 6Z"/>')} Collection</button><button class="share-link" onclick="copyText(location.href)">${icon('<path d="M19.9 3.5 3.8 9.7a.8.8 0 0 0 0 1.5l6.8 2.2 2.2 6.8a.8.8 0 0 0 1.5 0l6.2-16.1a.5.5 0 0 0-.6-.6Z M10.6 13.4l9.3-9.3"/>')} Share</button></div><div class="row">Credit is required <button class="credit" title="Copy credit" onclick="copyText(copy.credit)">${esc(copy.credit)}</button></div><div class="tools"><button class="report-link" onclick="report(this)" ${reports.has(p.id) ? "disabled" : ""}>${icon('<path d="M5 21V4c5-5 9 4 15 0v11c-6 4-10-5-15 0"/>')}<span>${reports.has(p.id) ? "Reported" : "Report broken link"}</span></button></div></div></div>` +
    section(
      esc(copy.related + " " + activeCat),
      packs.filter((a) => a.cats.includes(activeCat) && a !== p),
    )
}
async function copyText(s) {
  try {
    await navigator.clipboard.writeText(s)
    say("Copied")
  } catch {
    popup("Copy manually", "<textarea readonly>" + esc(s) + "</textarea>")
  }
}

function download() {
  const p = packs[current]
  window.open(p.link, "_blank", "noopener,noreferrer")
  track("download", p.title)
  const id = scopedId(packs[current].id)
  historyList = [id, ...historyList.filter((i) => i !== id)]
  persist()
}
async function report(button) {
  if (!verified()) return
  const label = button.querySelector("span")
  const id = packs[current].id
  button.disabled = true
  label.textContent = "Reporting…"
  try {
    const res = await fetch("/api/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, exclusive }),
    })
    if (!res.ok) throw Error()
    reports.add(id)
    label.textContent = "Reported"
    say("Broken link reported")
  } catch {
    button.disabled = false
    label.textContent = "Report broken link"
    say("Could not send report. Please try again.")
  }
}
function collect() {
  popup(
    "Add to collection",
    collections
      .map(
        (a, i) =>
          '<p><button onclick="addTo(' +
          i +
          ')">' +
          (a.ids.has(scopedId(packs[current].id)) ? "Remove from " : "Add to ") +
          esc(a.name) +
          "</button></p>",
      )
      .join("") +
      '<form onsubmit="event.preventDefault();createCollection(this.n.value)"><input required name="n" maxlength="150" oninput="this.setCustomValidity(&quot;&quot;)" placeholder="New collection name"><p><button class="primary">Create and add</button></p></form>',
  )
}
function createCollection(name) {
  if (!name.trim()) return
  name = name.trim()
  if (name.length > 150 || collections.length >= 400 || collections.some((c) => c.name === name)) {
    $("modal")
      .querySelector("input")
      .setCustomValidity("Choose a unique name up to 150 characters. Maximum 400 collections.")
    $("modal").querySelector("input").reportValidity()
    return
  }
  collections.push({ name, ids: new Set() })
  addTo(collections.length - 1)
}
function addTo(i) {
  const c = collections[i],
    remove = c.ids.has(scopedId(packs[current].id))
  if (remove) c.ids.delete(scopedId(packs[current].id))
  else c.ids.add(scopedId(packs[current].id))
  persist()
  modal.close()
  say((remove ? "Removed from " : "Saved to ") + c.name)
}
const editingCollections = new Set()
function editCollection(button) {
  const section = button.closest(".collection")
  const name = section.dataset.name
  const editing = section.classList.toggle("editing")
  if (editing) editingCollections.add(name)
  else editingCollections.delete(name)
  button.textContent = editing ? "Done" : "Edit"
  button.setAttribute("aria-expanded", String(editing))
}
function renameCollection(name) {
  popup(
    "Rename collection",
    `<form id="renameForm" class="entry">
 <label>Collection name<input name="newName" required maxlength="150"></label>
 <p role="status"></p><div class="row"><button type="button" onclick="modal.close()">Cancel</button>
 <button class="primary">Save name</button></div></form>`,
  )
  const form = $("renameForm")
  const input = form.elements.newName
  input.value = name
  input.select()
  form.onsubmit = (event) => {
    event.preventDefault()
    const next = input.value.trim()
    if (next === name) return modal.close()
    const collection = collections.find((c) => c.name === name)
    if (!collection || !next || collections.some((c) => c.name === next)) {
      form.querySelector("p").textContent = !collection
        ? "This collection has changed. Reopen My library."
        : "Choose a unique, non-empty name."
      return
    }
    collection.name = next
    editingCollections.delete(name)
    editingCollections.add(next)
    modal.close()
    persist()
    library()
    say("Collection renamed")
  }
}
function removePack(button) {
  const name = button.closest(".collection").dataset.name
  const collection = collections.find((item) => item.name === name)
  if (!collection?.ids.delete(button.dataset.id)) return
  persist()
  library()
  say("Removed from " + name)
}
function confirmDeleteCollection(name) {
  popup(
    "Delete collection?",
    `
    <p class="deletePrompt">Delete “${esc(name)}” from My library? Your favourites, other collections and download history will stay the same.</p>
    <div class="row"><button onclick="modal.close()">Cancel</button>
    <button class="primary" id="deleteCollection">Delete collection</button></div>`,
  )
  $("deleteCollection").onclick = () => {
    editingCollections.delete(name)
    collections = collections.filter((item) => item.name !== name)
    modal.close()
    persist()
    library()
    say("Collection deleted")
  }
}
let exclusiveCards,
  loadingExclusive = false
async function loadExclusiveCards() {
  loadingExclusive = true
  try {
    const response = await fetch("/api/exclusive-packs", { cache: "no-store" })
    if (response.status === 403) exclusiveCards = []
    else {
      if (!response.ok) throw Error()
      const data = await response.json()
      exclusiveCards = data.packs.map((p) => ({
        id: String(p.id || p.img),
        libraryId: "x:" + (p.id || p.img),
        title: packTitle(p),
        img: esc(imgSrc(p.img)),
        added: p.added,
        highlightedAt: p.highlightedAt,
        updated: p.updated,
        hidden: p.hidden,
        cats: [p.category, ...(p.also || [])],
        show: [!p.hidden?.includes("res")],
        values: [/^4\s*k$/i.test(p.res) ? "4K" : p.res],
      }))
    }
  } catch {
    if ($("exclusiveStatus"))
      $("exclusiveStatus").textContent = "Could not load exclusive packs. Reload to retry."
  } finally {
    loadingExclusive = false
  }
  if (exclusiveCards && location.hash === "#library") library()
}
function library() {
  const cards = new Map(packs.map((p) => ["m:" + p.id, p]))
  for (const p of exclusiveCards || []) cards.set(p.libraryId, p)
  const waiting =
    me.loggedIn &&
    !exclusiveCards &&
    [...fav, ...historyList, ...following, ...collections.flatMap((c) => [...c.ids])].some((id) =>
      id.startsWith("x:"),
    )
  if (waiting && !loadingExclusive) loadExclusiveCards()
  const links = [...following]
    .map((id) => {
      const name = id.slice(2)
      if (id.startsWith("x:"))
        return exclusiveCards?.some(p => p.cats.includes(name))
          ? `<a href="/exclusive/#browse/Newest/name:${encodeURIComponent(name)}">${esc(name)} · Exclusive</a>`
          : ""
      const index = groups.indexOf(name)
      return index < 0 ? "" : `<a href="#browse/Newest/${index}">${esc(name)}</a>`
    })
    .join("")

  app.innerHTML =
    hero(copy.libraryTitle) +
    (waiting ? '<p id="exclusiveStatus" role="status">Loading exclusive packs…</p>' : "") +
    '<p id="syncStatus" class="muted" role="status">' +
    esc(syncText) +
    "</p>" +
    (cloud && guestLibrary()
      ? '<button onclick="importLibrary()">Import this browser’s library</button> '
      : "") +
    '<button class="plain" onclick="historyList=[];persist();library()">Clear download history</button>' +
    [
      [copy.favourites, fav],
      ...collections.map((a) => [a.name, a.ids, true]),
      [copy.historyTitle, historyList],
    ]
      .map(([name, ids, isCollection]) => {
        const items = [...ids].map((id) => cards.get(id)).filter(Boolean)
        const editing = isCollection && editingCollections.has(name)
        const controls = isCollection
          ? `<div class="row">
          <button aria-expanded="${editing}" onclick="editCollection(this)">${editing ? "Done" : "Edit"}</button>
          <button class="editOnly" onclick="renameCollection(this.closest('.collection').dataset.name)">Rename</button>
          <button class="editOnly" onclick="confirmDeleteCollection(this.closest('.collection').dataset.name)">Delete collection</button>
          </div>`
          : ""
        return `<section${isCollection ? ` class="collection${editing ? " editing" : ""}" data-name="${esc(name)}"` : ""}>
          <div class="split"><h2>${esc(name)}</h2>${controls}</div>
          ${items.length ? grid(items, "", false, isCollection ? name : null) : '<a class="plain" href="#browse">Browse packs →</a>'}
        </section>`
      })
      .join("") +
    "<h2>" +
    esc(copy.followingTitle) +
    '</h2><div class="tools">' +
    (links || "Choose a category in Browse to follow it.") +
    "</div>"
}
let lastView = ""
function refresh() {
  clearTimeout(categoryTimer)
  rowObserver.disconnect()
  if (!ready) return
  toggleMenu(false)
  document.title = "sceneagb — ariana grande scenepack archive"
  if (!location.hash.startsWith("#pack/")) lastView = ""
  let parts = location.hash
      .slice(1)
      .split("/")
      .map((x) => {
        try {
          return decodeURIComponent(x)
        } catch {
          return ""
        }
      }),
    route = parts[0] || "home"
  if (route !== "library") editingCollections.clear()
  if (!exclusive)
    document.querySelectorAll("nav a").forEach((a) => a.classList.toggle("on", a.hash === "#" + route))
  if (exclusive) {
    document.title = "Exclusive — sceneagb"
    if (["requests", "showcase", "library"].includes(route)) {
      location.replace("/#" + route)
      return
    }
  }
  if (route === "browse") browse(parts)
  else if (route === "library") {
    exclusiveCards = undefined
    library()
  } else if (route === "requests") {
    if (parts[1] === "new") history.replaceState(history.state, "", "#requests")
    board()
    if (parts[1] === "new") requestForm()
  } else if (route === "showcase") showcase()
  else if (route === "pack") detail(packs.find((p) => p.id === parts[1]))
  else home()
  const search = app.querySelector("input[type=search]")
  if (search && route !== "browse") startSearchTypewriter(search)
}
function startSearchTypewriter(searchInput, pool = packs) {
  clearTimeout(searchInput.animationTimer)
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    searchInput.placeholder = "search scenepacks..."
    return
  }
  // random selection each visit instead of newest-first
  const shuffled = [...pool].sort(() => Math.random() - 0.5)
  const words = shuffled.slice(0, 20).map((p) => `"${p.title}"...`)
  if (words.length === 0) return
  let wordIndex = 0,
    charIndex = 0,
    deleting = false

  function tick() {
    if (!searchInput.isConnected) return
    if (searchInput === document.activeElement || searchInput.value) {
      searchInput.placeholder = "search scenepacks..."
      searchInput.animationTimer = setTimeout(tick, 200)
      return
    }
    const current = words[wordIndex]
    if (!deleting) {
      charIndex++
      searchInput.placeholder = "search " + current.slice(0, charIndex)
      if (charIndex === current.length) {
        deleting = true
        searchInput.animationTimer = setTimeout(tick, 1300)
        return
      }
    } else {
      charIndex--
      searchInput.placeholder = "search " + current.slice(0, charIndex)
      if (charIndex === 0) {
        deleting = false
        wordIndex = (wordIndex + 1) % words.length
      }
    }
    searchInput.animationTimer = setTimeout(tick, deleting ? 30 : 65)
  }
  tick()
}
history.scrollRestoration = "manual"
app.addEventListener("click", (e) => {
  const link = e.target.closest('a[href^="#pack/"],a[href^="#browse/Newest/"]')
  if (!link || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button !== 0) return
  e.preventDefault()
  const route = location.hash.slice(1).split("/")[0]
  const source =
    {
      browse: groups[location.hash.split("/")[2]] || "results",
      library: "my library",
      showcase: "showcase",
      pack: packs[current].title,
    }[route] || "home"
  const rows = {}
  for (const rail of app.querySelectorAll(".rail")) {
    const strip = rail.querySelector(".grid")
    // Preserve partial-card offsets when returning from a pack on touch screens.
    const stride = strip.firstElementChild.getBoundingClientRect().width + parseFloat(getComputedStyle(strip).columnGap)
    rows[rail.dataset.mode] = Math.max(0, Math.min(strip.scrollLeft, strip.scrollWidth - strip.clientWidth)) / stride
  }
  history.replaceState({ ...history.state, offset: scrollY, rows }, "")
  history.pushState({ source }, "", link.hash)
  refresh()
  scrollTo(0, 0)
})
window.onhashchange = () => {
  modal.close()
  refresh()
  scrollTo(0, history.state?.offset || 0)
}

function editPack() {
  if (!me.isAdmin) return
  const pack = packs[current]
  const original = catalogue.packs[pack.index]
  const inputs = [
    ["title", "Title", 120],
    ["link", "Download link", 500],
    ["tags", "Tags (comma separated)", 420],
  ]
  const stats = statKeys.map((key, i) => {
    const date = key === "updated"
    const value = date && original.updated ? new Date(original.updated).toISOString().slice(0, 10) : original[key] || ""
    return `<div><label><input type="checkbox" data-stat="${key}" ${original.hidden?.includes(key) ? "" : "checked"}> ${fields[i]}</label>
      <input aria-label="${fields[i]} value" name="${key}" type="${date ? "date" : "text"}" maxlength="${i < 2 ? 20 : 40}" placeholder="Optional" value="${esc(value)}"></div>`
  }).join("")
  popup(
    "Edit scenepack",
    `<form class="entry" id="packEditor">${inputs.map(([key, label, max]) => `<label>${label}<input name="${key}" maxlength="${max}" ${key === "link" ? 'type="url" required' : key === "title" ? "required" : ""} value="${esc(key === "tags" ? (original.tags || []).join(", ") : key === "title" ? pack.title : original[key] || "")}"></label>`).join("")}<p role="status"></p><button class="primary">Save changes</button></form>`,
  )
  $("packEditor").querySelector("p").insertAdjacentHTML("beforebegin", `
    <label class="highlight-option"><input id="highlightPack" type="checkbox" ${recentlyUpdated(pack) ? "checked" : ""}> Recently updated · 7 days</label>
    <div class="pack-stats">${stats}</div>
    <small>Untick to hide a field. Blank fields stay hidden.</small>`)
  setupPackInputs($("packEditor"))
  $("packEditor").onsubmit = async (event) => {
    event.preventDefault()
    const form = event.target,
      button = form.querySelector("button")
    button.disabled = true
    try {
      const edit = { id: pack.id, exclusive, ...Object.fromEntries(new FormData(form)) }
      edit.hidden = [...form.querySelectorAll("[data-stat]:not(:checked)")].map(el => el.dataset.stat)
      const date = form.elements.updated
      if (date.value === date.defaultValue) delete edit.updated
      else edit.updated = date.valueAsNumber || 0
      const highlight = $("highlightPack")
      if (highlight.checked !== highlight.defaultChecked) edit.highlight = highlight.checked
      const response = await fetch("/api/admin/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ edit, baseVersion: catalogueVersion }),
      })
      const result = await response.json()
      if (!response.ok)
        throw Error(
          response.status === 409
            ? "The catalogue changed. Reload before editing."
            : result.error || "Could not save",
        )
      const saved = snapshot(),
        ranking = trending.map((p) => p.id)
      // Inline edits return the stored pack, including any hidden memberships.
      catalogue.packs[pack.index] = { ...result.pack, category: original.category, also: original.also }
      catalogue.version = result.version
      buildCatalogue(catalogue)
      restore(saved)
      trending = ranking.map((id) => packs.find((p) => p.id === id)).filter(Boolean)
      if (form.isConnected) modal.close()
      refresh()
      say("Scenepack updated")
    } catch (error) {
      form.querySelector("p").textContent = error.message
      button.disabled = false
    }
  }
}
