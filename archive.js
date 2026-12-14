const page = document.body.dataset.page || "archive"
const exclusive = page === "exclusive"
const libraryKey = exclusive ? "sceneagb-exclusive-library" : "sceneagb-library"
let ready = false
function toggleMenu(open) {
  const drawer = $("drawer")
  if (open && !drawer.open) {
    drawer.append($("navigation"))
    drawer.showModal()
  } else if (!open && drawer.open) {
    drawer.close()
    document.querySelector("header .row").before($("navigation"))
  }
  $("menu").setAttribute("aria-expanded", String(drawer.open))
}
const fields = [
  "Resolution",
  "Storage size",
  "Frame rate",
  "Duration",
  "Videos",
  "Format",
  "Year",
  "Updated",
]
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
  covers = [],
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
function theme(toggle = true) {
  if (toggle) document.body.classList.toggle("light")
  const light = document.body.classList.contains("light")
  $("theme").setAttribute("aria-label", light ? "Switch to dark mode" : "Switch to light mode")
  $("footerLogo").src = light ? "/images/logo-light.png" : "/images/logo.png"
  try {
    localStorage.setItem("sceneagb-theme", light ? "light" : "dark")
  } catch {}
}
function persist() {
  const ids = (items) => [...items].map((i) => packs[i].id)
  try {
    localStorage.setItem(
      libraryKey,
      JSON.stringify({
        fav: ids(fav),
        history: ids(historyList),
        following: [...following].map((i) => groups[i]),
        collections: collections.map((c) => ({ name: c.name, ids: ids(c.ids) })),
      }),
    )
  } catch {
    say("Browser storage unavailable. Changes will last this visit only.")
  }
}
function restore() {
  try {
    const data = JSON.parse(localStorage.getItem(libraryKey) || "{}")
    const indices = (items) =>
      (items || []).map((id) => packs.findIndex((p) => p.id === id)).filter((i) => i >= 0)
    fav = new Set(indices(data.fav))
    historyList = indices(data.history)
    collections = (data.collections || []).map((c) => ({ name: c.name, ids: new Set(indices(c.ids)) }))
    following = new Set((data.following || []).map((g) => groups.indexOf(g)).filter((i) => i >= 0))
  } catch {}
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

function linkType(link) {
  return link.includes("/folder/") ? "Folder" : "File"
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
      entry.latest = Math.max(entry.latest, p.added || 0)
    })
  })
  const out = []
  order.forEach((c) => {
    if (map.has(c.name)) {
      const entry = map.get(c.name)
      if (c.img) entry.cover = c.img // category's own thumbnail wins
      entry.added = Math.max(c.added || 0, entry.latest) // new pack inside = category counts as new
      out.push(entry)
      map.delete(c.name)
    }
  })
  ;[...map.keys()].sort().forEach((c) => {
    const entry = map.get(c)
    entry.added = entry.latest
    out.push(entry)
  })
  // categories with fresh content float to the top, newest first;
  // everything else keeps the admin's manual order
  const fresh = out.filter((e) => isNew(e)).sort((a, b) => (b.added || 0) - (a.added || 0))
  const rest = out.filter((e) => !isNew(e))
  return [...fresh, ...rest]
}

function buildCatalogue(data) {
  categories = data.categories || []
  packs = data.packs || []
  const cats = categoryData()
  groups = cats.map((c) => c.name)
  covers = cats.map((c) => esc(imgSrc(c.cover)))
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
      p.updated ? new Date(p.updated).toLocaleDateString("en-GB", { timeZone: "UTC" }) : "",
    ].map((v) => String(v || "").trim())
    const show = values.map(
      (v, i) =>
        !!v &&
        !(p.hidden || []).includes(
          ["res", "size", "fps", "duration", "videos", "format", "year", "updated"][i],
        ),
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
      folder: linkType(p.link) === "Folder",
      id: String(p.id || p.img),
    }
  })
  const legacy = packs.slice()
  packs.sort((a, b) => (b.added || 0) - (a.added || 0)).forEach((p, i) => (p.i = i))
  updated = packs.filter((p) => p.updated && p.show[7]).sort((a, b) => b.updated - a.updated)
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
  restore()
}
async function boot() {
  try {
    if (localStorage.getItem("sceneagb-theme") === "light") theme()
  } catch {}
  track("visit")
  const get = async (path) => {
    const r = await fetch(path)
    if (!r.ok) throw Error()
    return r.json()
  }
  $("drawer").addEventListener("cancel", (e) => {
    e.preventDefault()
    toggleMenu(false)
  })
  $("drawer").addEventListener("click", (e) => {
    if (e.target === $("drawer") && e.clientX >= $("drawer").getBoundingClientRect().right)
      toggleMenu(false)
  })
  matchMedia("(min-width: 761px)").addEventListener("change", (e) => {
    if (e.matches) toggleMenu(false)
  })
  if (page !== "archive") document.querySelector('nav a[href="/' + page + '/"]').classList.add("on")
  $("navigation").addEventListener("click", () => toggleMenu(false))
  const account = get("/api/me").catch(() => ({}))
  const weekly = page !== "archive" ? [] : get("/api/trending").catch(() => [])
  me = await account
  if (me.loggedIn) {
    $("account").classList.add("signed-in")
    $("account").textContent = me.username + " · Log out"
    $("account").href = "/auth/logout"
    if (me.isAdmin)
      document.querySelector("nav").insertAdjacentHTML("beforeend", '<a href="/admin/">Admin</a>')
  }
  if (page === "about") return
  if (exclusive) {
    if (!me.loggedIn) return gate("login")
    try {
      const res = await fetch("/api/exclusive-packs")
      if (!res.ok) return gate(res.status === 401 ? "login" : res.status === 403 ? "role" : "error")
      buildCatalogue(await res.json())
      ready = true
      refresh()
    } catch {
      gate("error")
    }
    return
  }
  try {
    const data = await get("/api/packs").catch(async () => ({ packs: await get("/packs.json") }))
    buildCatalogue(data)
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
  if (trending.length && $("weekly"))
    $("weekly").outerHTML = section("Trending this week", trending, "Trending")
}
function say(s) {
  $("toast").textContent = s
  clearTimeout(timer)
  timer = setTimeout(() => ($("toast").textContent = ""), 3000)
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
    '" onclick="toggleFav(' +
    i +
    ')">' +
    `<svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linejoin="round" fill="${fav.has(i) ? "currentColor" : "none"}"><path d="M12 6C8 1 2 4 2 9c0 4.2 4.7 8.2 8.2 10.6 1.2.8 2.4.8 3.6 0C17.3 17.2 22 13.2 22 9c0-5-6-8-10-3Z"/></svg>` +
    "</button>"
  )
}
function toggleFav(i) {
  fav.has(i) ? fav.delete(i) : fav.add(i)
  persist()
  refresh()
  say(fav.has(i) ? "Saved to favourites" : "Removed from favourites")
}
const uploadDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Europe/London",
})
function uploaded(value) {
  const date = new Date(Number(value))
  if (!value || !Number.isFinite(date.getTime())) return ""
  return `<time datetime="${date.toISOString()}">Uploaded ${uploadDate.format(date)}</time>`
}
function grid(list, mode = "") {
  return (
    '<div class="grid">' +
    list
      .map((p, n) => {
        let badge =
          mode === "Trending"
            ? "#" + (n + 1)
            : mode === "Updated"
              ? "UPDATED"
              : isNew(p)
                ? "NEW"
                : p.show[0] && p.values[0] === "4K"
                  ? "4K"
                  : ""
        return (
          '<article class="card"><a href="#pack/' +
          encodeURIComponent(p.id) +
          '"><div class="art"><img loading="lazy" alt="" src="' +
          p.img +
          '"></div>' +
          (badge ? '<span class="badge">' + badge + "</span>" : "") +
          '<span class="title">' +
          esc(p.title) +
          "</span>" +
          uploaded(p.added) +
          "</a>" +
          heart(p.i) +
          "</article>"
        )
      })
      .join("") +
    "</div>"
  )
}
function section(title, list, mode) {
  if (!list.length) return ""
  return (
    '<section><div class="split"><h2>' +
    title +
    "</h2>" +
    (mode ? '<a class="plain" href="#browse/' + mode + '">View all →</a>' : "") +
    "</div>" +
    grid(list.slice(0, 6), mode) +
    "</section>"
  )
}
function gate(mode) {
  const message =
    mode === "login"
      ? "Sign in with Discord to verify your booster status."
      : mode === "role"
        ? "Only active server boosters can enter. If you just boosted the server, refresh this page."
        : "We couldn’t check your access. Please try again."
  app.innerHTML = `<div class="hero intro"><div class="label">sceneagb / boosters only</div><h1>Exclusive scenepacks</h1></div>
  <section class="gate"><h2>Booster access</h2><p>${message}</p><div class="row">
  ${mode === "login" ? '<a class="action primary" href="/auth/login?redirect=/exclusive/">Verify with Discord →</a>' : '<button class="primary" onclick="location.reload()">Refresh</button>'}
  <a class="action" href="https://discord.gg/HdQSnmwqVz" target="_blank" rel="noopener">Join Discord ↗</a></div></section>`
}
function home() {
  app.innerHTML =
    `<div class="hero"><div class="label">sceneagb / ariana grande</div><h1>Scenepack archive</h1><form onsubmit="event.preventDefault();location.hash='browse/Newest//'+encodeURIComponent(this.q.value)"><input name="q" type="search" aria-label="Search archive" placeholder="Search scenepacks, shows, tours…"><button aria-label="Search">→</button></form></div>` +
    (exclusive
      ? '<div class="tools"><a class="plain" href="#library">My exclusive library →</a></div>'
      : "") +
    section("Recently added", packs, "Newest") +
    (trending.length ? section("Trending this week", trending, "Trending") : '<div id="weekly"></div>') +
    '<section><div class="split"><h2>Browse by category</h2><a class="plain" href="#browse">All packs →</a></div><div class="grid categories">' +
    groups
      .map((g, i) => {
        let a = packs.filter((p) => p.cats.includes(g))
        return (
          '<a href="#browse/Newest/' +
          i +
          '"><div class="art"><img alt="" loading="lazy" src="' +
          covers[i] +
          '"></div><span class="title">' +
          esc(g) +
          "</span><small>" +
          a.length +
          " pack" +
          (a.length === 1 ? "" : "s") +
          "</small></a>"
        )
      })
      .join("") +
    "</div></section>" +
    section("Recently updated", updated, "Updated")
  if (exclusive) {
    app.querySelector("h1").textContent = "Exclusive scenepacks"
    app.querySelector(".hero .label").textContent = "sceneagb / booster access"
    if (!packs.length)
      app.innerHTML =
        '<div class="hero intro"><h1>Exclusive scenepacks</h1></div><p>No exclusive packs yet.</p>'
  }
}
function options(arr, v) {
  return arr.map((x) => "<option " + (x === v ? "selected" : "") + ">" + esc(x) + "</option>").join("")
}
function browse(parts) {
  let [, order, c, q, y, r, size, tag] = parts
  if (/^(19|20)\d{2}$/.test(tag)) {
    y = tag
    tag = ""
  }
  if (/^4\s*k$/i.test(r)) r = "4K"
  const years = [...new Set(packs.flatMap((p) => p.years))].sort().reverse()
  app.innerHTML =
    '<div id="returnLink"></div><h1 id="archiveTitle">Browse scenepacks</h1><div class="tools" id="filters"><input id="query" aria-label="Search" type="search" placeholder="Search the archive" value="' +
    esc(q || "") +
    '"><button id="filterToggle" aria-expanded="false" aria-controls="filterOptions">Filters</button><div id="filterOptions" hidden>' +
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
    '<button onclick="location.hash=\'browse\';browse([])">Clear</button></div></div><div id="selectedTag"></div><div id="results"></div>'
  $("filters").dataset.tag = tag || ""
  $("filterToggle").onclick = () => {
    const panel = $("filterOptions")
    panel.hidden = !panel.hidden
    $("filterToggle").setAttribute("aria-expanded", String(!panel.hidden))
  }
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
  $("filterToggle").textContent = count ? "Filters (" + count + ")" : "Filters"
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
  $("archiveTitle").textContent = idx < 0 ? "Browse scenepacks" : c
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
  let list = (o === "Trending" ? trending : o === "Updated" ? updated : packs).filter((p) => {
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
        (following.has(idx) ? "✓ Following" : "Follow category") +
        "</button>"
      : "") +
    "</div>" +
    (list.length ? grid(list, o) : 'No matches. <a class="plain" href="/#requests">Request a pack →</a>')
}
function follow(i) {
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
  const back = source
    ? '<button class="plain" onclick="history.back()">&#8592; Back to ' + esc(source) + "</button>"
    : '<a href="#home" class="plain">&#8592; Back to home</a>'
  app.innerHTML =
    back +
    '<div class="detail"><div><div class="card"><img alt="' +
    esc(p.title) +
    '" src="' +
    p.img +
    '">' +
    heart(i) +
    "</div>" +
    (p.video ? '<video controls muted playsinline src="' + esc(p.video) + '"></video>' : "") +
    '</div><div><span class="label">' +
    esc(activeCat) +
    " · " +
    (p.folder ? "MEGA folder" : "Single video") +
    "</span><h1>" +
    esc(p.title) +
    "</h1>" +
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
    `<div class="tools"><button class="primary" onclick="download()">${p.folder ? "Open folder" : "Download"} on MEGA ↗</button><button onclick="collect()">+ Collection</button><button onclick="copyText(location.href)">Share</button></div><div class="row">Credit is required <button class="credit" title="Copy @sceneagb" onclick="copyText('@sceneagb')">@sceneagb</button></div><div class="tools"><button onclick="report()">${reports.has(i) ? "Reported" : "Report broken link"}</button></div><small>Opens MEGA in a new tab</small></div></div>` +
    section(
      "More from " + esc(activeCat),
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
  historyList = [current, ...historyList.filter((i) => i !== current)]
  persist()
}
function report() {
  requestForm(true)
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
          (a.ids.has(current) ? "Remove from " : "Add to ") +
          esc(a.name) +
          "</button></p>",
      )
      .join("") +
      '<form onsubmit="event.preventDefault();createCollection(this.n.value)"><input required name="n" placeholder="New collection name"><p><button class="primary">Create and add</button></p></form>',
  )
}
function createCollection(name) {
  if (!name.trim()) return
  collections.push({ name, ids: new Set() })
  addTo(collections.length - 1)
}
function addTo(i) {
  const c = collections[i],
    remove = c.ids.has(current)
  if (remove) c.ids.delete(current)
  else c.ids.add(current)
  persist()
  modal.close()
  say((remove ? "Removed from " : "Saved to ") + c.name)
}
function library() {
  app.innerHTML =
    '<h1>My library</h1><p class="muted">Saved on this browser</p><button class="plain" onclick="historyList=[];persist();library()">Clear download history</button>' +
    [["Favourites", fav], ...collections.map((a) => [a.name, a.ids]), ["Download history", historyList]]
      .map(
        ([name, ids]) =>
          '<section><div class="split"><h2>' +
          esc(name) +
          "</h2></div>" +
          ([...ids].length
            ? grid([...ids].map((i) => packs[i]))
            : '<a class="plain" href="#browse">Browse packs →</a>') +
          "</section>",
      )
      .join("") +
    '<h2>Following</h2><div class="tools">' +
    ([...following]
      .map((i) => '<a href="#browse/Newest/' + i + '">' + esc(groups[i]) + "</a>")
      .join("") || "Choose a category in Browse to follow it.") +
    "</div>"
}
let lastView = ""
function refresh() {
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
  if (!exclusive)
    document.querySelectorAll("nav a").forEach((a) => a.classList.toggle("on", a.hash === "#" + route))
  if (exclusive) {
    document.title = "Exclusive — sceneagb"
    if (["requests", "showcase"].includes(route)) {
      location.replace("/#" + route)
      return
    }
  }
  if (route === "browse") browse(parts)
  else if (route === "library") library()
  else if (route === "requests") board()
  else if (route === "showcase") showcase()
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
  history.replaceState({ ...history.state, offset: scrollY }, "")
  history.pushState({ source }, "", link.hash)
  refresh()
  scrollTo(0, 0)
})
window.onhashchange = () => {
  modal.close()
  refresh()
  scrollTo(0, history.state?.offset || 0)
}
