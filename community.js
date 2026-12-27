let entries = [],
  boardVersion = 0
async function community(data, editsOnly = false) {
  const res = await fetch(
    editsOnly ? "/api/community?showcase=1" : "/api/community",
    data
      ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) }
      : {},
  )
  if (!res.ok) throw Error((await res.json()).error)
  return res.json()
}
function board() {
  loadBoard(false)
}
function showcaseIcon(platform) {
  const svg = '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor">'
  if (platform === "TikTok")
    return svg + '<path d="M13 2h4a5.5 5.5 0 0 0 5.5 5.5v4A9.5 9.5 0 0 1 17 9.75V16a7 7 0 1 1-7.9-6.94v4.08A3 3 0 1 0 13 16Z"/></svg>'
  if (platform === "Instagram")
    return svg + '<g fill="none" stroke="currentColor" stroke-width="2.2"><rect x="2.5" y="2.5" width="19" height="19" rx="5.5"/><circle cx="12" cy="12" r="4.5"/></g><circle cx="17.8" cy="6.3" r="1.3"/></svg>'
  return "↗"
}
let editingShowcase = false
function toggleShowcaseEdit(button) {
  editingShowcase = !editingShowcase
  button.textContent = editingShowcase ? "Done" : "Edit"
  button.setAttribute("aria-pressed", String(editingShowcase))
  $("showcaseGrid").classList.toggle("editing", editingShowcase)
}
function showcase() {
  editingShowcase = false
  loadBoard(true)
}
async function loadBoard(edits) {
  const version = ++boardVersion
  const route = location.hash
  const initial = entries
  renderBoard(edits, "Loading…")
  try {
    const result = await community(null, edits)
    if (location.hash !== route || version !== boardVersion) return
    entries =
      entries === initial
        ? result
        : [
            ...entries.filter(
              (item) => !initial.includes(item) && !result.some((r) => r.id === item.id),
            ),
            ...result,
          ]
    renderBoard(edits)
  } catch {
    if (location.hash === route && version === boardVersion)
      renderBoard(edits, "Could not load entries. Please try again later.")
  }
}
function renderBoard(edits, message = "") {
  const controls = (i, request) =>
    me.isAdmin
      ? `<div class="row">${request ? '<button onclick="manage(' + i + ',&quot;promote&quot;)">Move to coming soon</button>' : ""}<button onclick="editor(entries[${i}].type,${i})">Edit</button><button class="plain" onclick="manage(${i},'remove')">Remove</button></div>`
      : ""
  const add = (type) =>
    me.isAdmin
      ? `<button onclick="editor('${type}')">+ Add ${type === "edit" ? "edit" : type === "soon" ? "upcoming pack" : "voting option"}</button>`
      : ""
  const ordered = entries.map((item, index) => ({ item, index }))
  const rows = (type) =>
    message ||
    ordered
      .filter(({ item }) => item.type === type)
      .sort((a, b) => (type === "request" ? b.item.votes - a.item.votes : 0))
      .map(({ item: a, index: i }) => {
        if (type === "edit") {
          const platform = /instagram\.com\//i.test(a.url)
            ? "Instagram"
            : /tiktok\.com\//i.test(a.url)
              ? "TikTok"
              : "Video"
          const cover =
            "/api/showcase-cover?id=" +
            encodeURIComponent(a.id) +
            "&v=" +
            encodeURIComponent(a.url.split("?")[0].split("/").filter(Boolean).pop())
          return `<article class="card showfilm"><a href="${esc(a.url)}" rel="noopener noreferrer" target="_blank" aria-label="Watch ${esc(a.credit)} on ${platform}">
            <div class="art"><span class="watchFallback">Watch edit ↗</span><img loading="lazy" alt="" src="${cover}" onerror="this.remove()"><span class="badge">${showcaseIcon(platform)}</span></div>
            <span class="title">${esc(a.credit)}</span></a>${controls(i)}</article>`
        }
        if (type === "soon")
          return `<article class="box"><span class="label">In progress</span><span class="title">${esc(a.title)}</span>${controls(i)}</article>`
        const details = a.hasDescription
          ? `<button class="title requestTitle" aria-expanded="false" aria-controls="description-${i}" onclick="toggleDescription(${i},this)">${esc(a.title)}</button><p id="description-${i}" class="muted" hidden aria-live="polite"></p>`
          : `<span class="title">${esc(a.title)}</span>`
        return `<article class="box"><div class="split">${a.priority ? `<span class="priority-label">${boosterIcon} Priority</span>` : '<span class="label">Requested</span>'}<button aria-pressed="${a.mine}" class="${a.mine ? "on" : ""}" onclick="vote(${i},this)">${a.mine ? "✓ Voted" : "↑ Vote"} · ${a.votes}</button></div>${details}${controls(i, true)}</article>`
      })
      .join("") ||
    '<p class="muted">Nothing here yet.</p>'
  app.innerHTML =
    hero(edits ? copy.showcaseTitle : copy.requestsTitle) +
    (edits
      ? `<section><p class="muted">${esc(copy.showcaseInfo)}</p><div id="showcaseGrid" class="grid showcaseGrid${editingShowcase ? " editing" : ""}">${rows("edit")}</div></section>`
      : `<section><div class="split"><h2>${esc(copy.soonTitle)}</h2>${add("soon")}</div><div class="community">${rows("soon")}</div></section><section><div class="split"><h2>${esc(copy.voteTitle)}</h2><div class="row">${add("request")}<button class="primary" onclick="requestForm()">+ Request a pack</button></div></div><p class="muted">${esc(copy.voteInfo)}</p><div id="votes">${rows("request")}</div></section>`)
  if (edits && me.isAdmin && !message) {
    const panel = document.createElement("section")
    const toolbar = document.createElement("div")
    toolbar.className = "split showcaseToolbar"
    toolbar.innerHTML = `${add("edit")}<button aria-controls="showcaseGrid" aria-pressed="${editingShowcase}" onclick="toggleShowcaseEdit(this)">${editingShowcase ? "Done" : "Edit"}</button>`
    app.querySelector(".hero").after(toolbar, panel)
    reviewPanel(panel)
  }
}
async function toggleDescription(index, button) {
  const item = entries[index]
  const text = $(button.getAttribute("aria-controls"))
  text.hidden = !text.hidden
  button.setAttribute("aria-expanded", String(!text.hidden))
  if (text.hidden) return
  text.textContent = item.description || "Loading…"
  if (item.description) return
  try {
    const res = await fetch("/api/community?request=" + encodeURIComponent(item.id))
    if (!res.ok) throw Error()
    item.description = (await res.json()).description
    text.textContent = item.description || "No description added."
  } catch {
    text.textContent = "Could not load the description. Close and reopen to retry."
  }
}
function verified() {
  if (me.hasAccess) return true
  popup(
    "Verified members",
    me.loggedIn
      ? '<p>Verify your membership in the sceneagb Discord to continue.</p><a href="https://discord.gg/HdQSnmwqVz">Open Discord ↗</a>'
      : '<a href="/auth/login?redirect=/">Log in with Discord →</a>',
  )
  return false
}
async function vote(i, btn) {
  if (!verified()) return
  const a = entries[i]
  btn.disabled = true
  try {
    await community({ action: "vote", id: a.id, on: !a.mine })
    a.mine = !a.mine
    a.votes += a.mine ? 1 : -1
    if (btn.isConnected) {
      const open = [...document.querySelectorAll('#votes .requestTitle[aria-expanded="true"]')].map(
        (button) => button.getAttribute("aria-controls"),
      )
      renderBoard(false)
      for (const id of open) document.querySelector(`#votes [aria-controls="${id}"]`)?.click()
    }
  } catch {
    say("Could not save your vote. Please retry.")
    btn.disabled = false
  }
}
async function manage(i, action) {
  if (action === "remove" && !confirm("Remove this entry from the public page?")) return
  const a = entries[i]
  try {
    await community({ action, id: a.id })
    if (action === "remove") entries = entries.filter((x) => x !== a)
    else a.type = "soon"
    if (["#requests", "#showcase"].includes(location.hash)) renderBoard(location.hash === "#showcase")
  } catch {
    say("Could not save changes. Please retry.")
  }
}
function editor(type, index, clip) {
  const previous = entries[index]
  popup(
    previous ? "Edit entry" : "Publish entry",
    `<form id="publish" class="entry">${type === "edit" ? `<label>Editor credit<input name="credit" required></label><label>Edit link<input name="url" type="url" required placeholder="https://"></label>` : `<label>Title<input name="title" required maxlength="120"></label>`}<p role="status"></p><button class="primary">${previous ? "Save changes" : "Publish"}</button></form>`,
  )
  if (previous)
    for (const field of ["title", "credit", "url"]) {
      const control = $("publish").elements.namedItem(field)
      if (control) control.value = previous[field] || ""
    }
  if (clip) {
    const fields = $("publish").elements
    fields.credit.value = clip.credit
    fields.url.value = clip.url
  }
  $("publish").onsubmit = async (e) => {
    e.preventDefault()
    const f = e.target,
      data = {
        ...Object.fromEntries(new FormData(f)),
        action: previous ? "update" : "add",
        id: previous?.id,
        type,
      }
    f.querySelector("button").disabled = true
    try {
      const result = await community(data)
      if (clip) await dismissClip(clip.id).catch(() => say("Published. Dismiss the review manually."))
      if (previous) Object.assign(previous, result.entry)
      else {
        entries = [result.entry, ...entries.filter((item) => !result.removedIds?.includes(item.id))]
      }
      modal.close()
      if (["#requests", "#showcase"].includes(location.hash)) renderBoard(location.hash === "#showcase")
    } catch (err) {
      f.querySelector("p").textContent = err.message
      f.querySelector("button").disabled = false
    }
  }
}
function requestForm() {
  if (!verified()) return
  popup(
    "Request a pack",
    `<form id="ask" class="entry"><small>${me.role === "owner" ? "Owners have unlimited requests." : "One request per day. Resets at midnight GMT."} Your title and description will be public and sent to Discord. Pictures go to Discord only.</small><label>Title<input name="title" required maxlength="100"></label>
 <label>Description (optional)<textarea name="publicDescription" maxlength="500"></textarea></label>
 <label>Pictures (optional)<input id="pictures" type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple></label>
 <small>Up to three images, 5 MB each.</small><div class="shots" id="shots"></div><p role="status"></p><button class="primary">Send request</button></form>`,
  )
  const form = $("ask"),
    status = form.querySelector("p"),
    files = []
  function paint() {
    $("shots").replaceChildren()
    files.forEach((f, j) => {
      const button = document.createElement("button"),
        im = document.createElement("img")
      button.type = "button"
      button.textContent = "Remove ×"
      im.src = f.url
      im.alt = f.file.name
      button.prepend(im)
      $("shots").append(button)
      button.onclick = () => {
        URL.revokeObjectURL(f.url)
        files.splice(j, 1)
        paint()
      }
    })
  }
  modal.addEventListener("close", () => files.forEach((f) => URL.revokeObjectURL(f.url)), { once: true })
  $("pictures").onchange = (e) => {
    status.textContent = ""
    for (const file of e.target.files) {
      if (
        files.length >= 3 ||
        file.size > 5242880 ||
        !["image/png", "image/jpeg", "image/gif", "image/webp"].includes(file.type)
      ) {
        status.textContent = "Some images could not be added. Check type, size and count."
        continue
      }
      files.push({ file, url: URL.createObjectURL(file) })
    }
    e.target.value = ""
    paint()
  }
  form.onsubmit = async (e) => {
    e.preventDefault()
    const data = new FormData(form)
    files.forEach((f) => data.append("files", f.file))
    const button = form.querySelector(".primary")
    button.disabled = true
    try {
      const res = await fetch("/api/request", { method: "POST", body: data })
      const result = await res.json()
      if (!res.ok) throw Error(result.error)
      if (form.isConnected) modal.close()
      if (location.hash === "#requests") {
        entries = [result.entry, ...entries.filter((item) => item.id !== result.entry.id)]
        renderBoard(false)
      }
      say(
        !result.sent
          ? "Request published. Discord delivery failed."
          : result.entry.priority && !result.tagged
            ? "Request sent. Couldn’t confirm the Priority tag on Discord."
            : "Request published and sent to Discord",
        3500,
      )
    } catch (err) {
      status.textContent = err.message
      button.disabled = false
    }
  }
}

async function dismissClip(id) {
  const response = await fetch("/api/showcase-review", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id }),
  })
  if (!response.ok) throw Error()
}
async function reviewPanel(panel) {
  panel.innerHTML =
    '<div class="split"><h2>TikTok tracker</h2><button>Refresh</button></div><p class="muted" role="status">Checking tracker…</p><div class="community"></div>'
  panel.querySelector("button").onclick = () => reviewPanel(panel)
  const status = panel.querySelector("p")
  try {
    const res = await fetch("/api/showcase-review", { cache: "no-store" })
    if (!res.ok) throw Error()
    const data = await res.json()
    status.textContent = [
      data.status,
      data.checked ? new Date(data.checked).toLocaleString("en-GB") : "",
      Number.isFinite(data.used) ? "$" + data.used.toFixed(2) + " account usage" : "",
      "New matches publish automatically",
      data.total ? data.total + " awaiting manual review" : "",
      ...(data.searches || []).filter(s => s.name === "TikTok").map(s => s.returned == null ? s.name + " failed" :
        s.name + " last run: " + s.returned + " returned, " + s.matched + " matched, " + s.added + " new"),
      "Admins only",
    ]
      .filter(Boolean)
      .join(" · ")
    for (const clip of data.clips) {
      const card = document.createElement("article")
      card.className = "box"
      card.style.overflowWrap = "anywhere"
      card.innerHTML = `<a class="reviewCover" href="${esc(clip.url)}" target="_blank" rel="noopener noreferrer"><span>Watch on ${esc(clip.platform)} ↗</span><img loading="lazy" alt="Preview by ${esc(clip.credit)}" src="/api/showcase-cover?review=${encodeURIComponent(clip.id)}" onerror="this.remove()"></a><span class="title">${esc(clip.credit)}</span><small>${new Date(clip.date).toLocaleString("en-GB")}</small><p>${esc(clip.caption)}</p><div class="row"><a class="action" target="_blank" rel="noopener noreferrer" href="${esc(clip.url)}">Watch on ${esc(clip.platform)} ↗</a><button class="primary">Review</button><button class="plain">Dismiss</button></div>`
      const review = card.querySelector(".primary")
      if (entries.some((entry) => entry.url === clip.url)) {
        review.textContent = "Already published"
        review.disabled = true
      }
      review.onclick = () => editor("edit", undefined, clip)
      card.querySelector(".plain").onclick = async (e) => {
        e.target.disabled = true
        try {
          await dismissClip(clip.id)
          card.remove()
          status.textContent = "Dismissed. Refresh to load more edits."
        } catch {
          say("Could not dismiss edit.")
          e.target.disabled = false
        }
      }
      panel.querySelector(".community").append(card)
    }
  } catch {
    status.textContent = "Could not load edit reviews."
  }
}
