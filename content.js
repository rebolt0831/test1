// Both editors submit the original input, including when a preset is selected.
function setupPackInputs(root) {
  const field = key => root.querySelector(`input[data-f="${key}"],input[name="${key}"]`)
  const date = field("updated")
  const dateMode = document.createElement("select")
  dateMode.setAttribute("aria-label", "Last updated date option")
  dateMode.add(new Option("Optional", ""))
  dateMode.add(new Option("Choose date", "date"))
  dateMode.value = date.value ? "date" : ""
  date.hidden = !date.value
  date.style.marginTop = "6px"
  date.before(dateMode)
  dateMode.addEventListener("change", () => {
    date.hidden = !dateMode.value
    if (date.hidden) {
      date.value = ""
      date.dispatchEvent(new Event("input", { bubbles: true }))
    } else date.focus()
  })
  const highlight = root.querySelector('[data-f="highlight"],#highlightPack')
  highlight?.addEventListener("change", () => {
    if (!highlight.checked) return
    const now = new Date()
    dateMode.value = "date"
    date.hidden = false
    date.valueAsNumber = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
    date.dispatchEvent(new Event("input", { bubbles: true }))
  })

  function presets(key, label, values) {
    const input = field(key)
    const select = document.createElement("select")
    select.setAttribute("aria-label", label)
    select.add(new Option("Optional", ""))
    for (const value of values) select.add(new Option(value, value))
    select.add(new Option("Custom", "custom"))
    let custom = input.value && !values.includes(input.value) ? input.value : ""
    select.value = custom ? "custom" : input.value
    input.hidden = select.value !== "custom"
    input.placeholder = "Custom " + label.toLowerCase()
    input.setAttribute("aria-label", input.placeholder)
    input.style.marginTop = "6px"
    input.before(select)
    select.addEventListener("change", () => {
      if (!input.hidden) custom = input.value
      input.hidden = select.value !== "custom"
      input.value = input.hidden ? select.value : custom
      input.dispatchEvent(new Event("input", { bubbles: true }))
      if (!input.hidden) input.focus()
    })
  }
  presets("res", "Resolution", ["480p", "720p", "1080p", "1440p", "4K", "8K", "Quality varies"])
  presets("fps", "Frame rate", ["23.976", "24", "25", "29.97", "30", "50", "59.94", "60", "120", "Frame rate varies"])
}

const siteFields = {
  "Shared header": {
    eyebrow: "sceneagb / ariana grande",
    bannerUrl: "",
    browseNav: "Browse",
    libraryNav: "My library",
    requestsNav: "Requests",
    showcaseNav: "Showcase",
    exclusiveNav: "Exclusive",
    aboutNav: "About",
  },
  "Homepage sections": {
    showRecent: "Show",
    showTrending: "Show",
    showCategories: "Show",
    showUpdated: "Show",
  },
  Homepage: {
    homeTitle: "Scenepack archive",
    recent: "Recently added",
    trending: "Trending this week",
    categoriesTitle: "Browse by category",
    updatedTitle: "Recently updated",
  },
  "Browse and packs": {
    browseTitle: "Browse scenepacks",
    credit: "@sceneagb",
    related: "More from",
  },
  Library: {
    libraryTitle: "My library",
    favourites: "Favourites",
    historyTitle: "Download history",
    followingTitle: "Following",
  },
  Requests: {
    requestsTitle: "Requests",
    soonTitle: "Coming soon",
    voteTitle: "Vote for a pack",
    voteInfo: "Vote for the packs you want next. Tap again to undo.",
  },
  Showcase: {
    showcaseTitle: "Editor showcase",
    showcaseInfo: "Community edits featuring sceneagb. Select an edit to watch the original post.",
  },
  Exclusive: {
    exclusiveTitle: "Exclusive scenepacks",
    exclusiveLabel: "sceneagb / booster access",
    boosterTitle: "Booster access",
    boosterInfo:
      "Only active server boosters can enter. If you just boosted the server, refresh this page.",
  },
  About: {
    aboutTitle: "About sceneagb",
    welcomeTitle: "Welcome to sceneagb",
    decoration: "∞ ☼｡𖦹 ° . ⋆♡",
    welcomeInfo:
      "We’re a fan-run archive of Ariana Grande footage for editors. Explore performances, interviews, music videos and more, all in one place.",
    usageTitle: "Using the packs",
    usageInfo:
      "Open a scenepack to see its details and download it through MEGA. Sign in with Discord to sync your favourites, collections and download history across devices.",
    joinTitle: "Join the community",
    joinInfo:
      "Visit Requests to suggest footage and vote, or explore edits in the Showcase. Discord server boosters also get access to exclusive packs.",
  },
  Admin: { adminTitle: "Admin", adminLabel: "sceneagb / team" },
  Footer: {
    tagline: "Premium scenepacks, catalogued for editors.",
    finePrint: "© 2026 sceneagb — fan-run archive, not affiliated with Ariana Grande or her team.",
    discordUrl: "https://discord.gg/HdQSnmwqVz",
    instagramUrl: "https://www.instagram.com/sceneagbpriv/",
    tiktokUrl: "https://www.tiktok.com/@sceneagb",
  },
}
const defaults = Object.assign({}, ...Object.values(siteFields))
const copy = { ...defaults }
let contentRevision = null
let bannerImage
function applyBanner(url) {
  const style = document.documentElement.style
  if (!url || !URL.canParse(url)) {
    bannerImage = null
    style.removeProperty("--banner")
    return
  }
  const image = new Image()
  bannerImage = image
  image.onload = () => {
    if (bannerImage === image) style.setProperty("--banner", 'url("' + image.src + '")')
  }
  image.onerror = () => {
    if (bannerImage === image) style.removeProperty("--banner")
  }
  image.src = new URL(url).href
}

function applyContent() {
  const set = (selector, key) => {
    const el = document.querySelector(selector)
    if (el) el.textContent = copy[key]
  }
  for (const key of ["browse", "library", "requests", "showcase", "exclusive", "about"]) {
    set('#navigation a[href$="#' + key + '"]', key + "Nav")
    set('#navigation a[href="/' + key + '/"]', key + "Nav")
  }
  set(".footer-tag", "tagline")
  set(".footer-fine", "finePrint")
  document
    .querySelectorAll(".footer-links a")
    .forEach((el, i) => (el.href = copy[["discordUrl", "instagramUrl", "tiktokUrl"][i]]))
  applyBanner(copy.bannerUrl)
  if (document.body.dataset.page === "admin") {
    set("main h1", "adminTitle")
    set("main .label", "adminLabel")
  }
  if (document.body.dataset.page === "about") {
    set(".hero h1", "aboutTitle")
    set(".hero .label", "eyebrow")
    const sections = document.querySelectorAll(".about-copy > div")
    ;["welcome", "usage", "join"].forEach((k, i) => {
      sections[i].querySelector("h2").textContent = copy[k + "Title"]
      if (k !== "join" || copy.joinInfo !== defaults.joinInfo)
        sections[i].querySelector(k === "welcome" ? "p+p" : "p").textContent = copy[k + "Info"]
    })
    set(".about-copy p", "decoration")
    const credit = document.querySelector(".credit")
    credit.textContent = copy.credit
    credit.title = "Copy " + copy.credit
    credit.onclick = () => copyText(copy.credit)
    sections[2].querySelector(".action").href = copy.discordUrl
  }
}
const contentReady = fetch("/api/site")
  .then(async (r) => {
    if (!r.ok) return
    const data = await r.json()
    Object.assign(copy, data.values)
    // This expired Discord attachment is now the bundled default.
    if (copy.bannerUrl?.startsWith("https://cdn.discordapp.com/attachments/1264055016658833470/1582161839226224710/website_final.jpg"))
      copy.bannerUrl = ""
    contentRevision = data.rev
  })
  .catch(() => {})
  .then(async () => {
    if (document.readyState === "loading")
      await new Promise((resolve) =>
        document.addEventListener("DOMContentLoaded", resolve, { once: true }),
      )
    applyContent()
  })
function contentEditor() {
  const form = document.getElementById("siteForm")
  for (const [section, fields] of Object.entries(siteFields)) {
    const group = document.createElement("details")
    const title = document.createElement("summary")
    title.textContent = section
    group.append(title)
    for (const [key, value] of Object.entries(fields)) {
      const label = document.createElement("label")
      label.textContent =
        key === "bannerUrl"
          ? "Banner URL · Leave blank for the default header photo"
          : key.replace(/[A-Z]/g, (c) => " " + c.toLowerCase()).replace(/^./, (c) => c.toUpperCase())
      const input = document.createElement(
        key.startsWith("show") && value === "Show" ? "select" : value.length > 75 ? "textarea" : "input",
      )
      if (input.tagName === "SELECT") input.append(new Option("Show"), new Option("Hide"))
      input.name = key
      input.maxLength = value.length > 75 ? 1500 : 100
      if (key.endsWith("Url")) {
        input.type = "url"
        input.maxLength = 1000
        input.placeholder = "https://"
      }
      input.value = copy[key]
      label.append(input)
      group.append(label)
      if (key === "bannerUrl") {
        const upload = document.createElement("button")
        upload.type = "button"
        upload.textContent = "Upload banner · up to 4 MB"
        upload.onclick = () => uploadImage(path => {
          input.value = new URL("/" + path, location.origin).href
          input.dispatchEvent(new Event("input", { bubbles: true }))
        }, upload)
        group.append(upload)
      }
    }
    form.append(group)
  }
  form.onsubmit = async (event) => {
    event.preventDefault()
    const status = form.querySelector("output")
    const button = form.querySelector("button")
    button.disabled = true
    try {
      if (contentRevision === null) throw Error("Reload to get the current settings.")
      const values = Object.fromEntries(
        [...new FormData(form)]
          .map(([k, v]) => [k, v.trim()])
          .filter(([k, v]) => v && v !== defaults[k]),
      )
      if (values.bannerUrl) new URL(values.bannerUrl)
      const res = await fetch("/api/site", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rev: contentRevision, values }),
      })
      const data = await res.json()
      if (!res.ok) throw Error(data.error || "Try again")
      contentRevision = data.rev
      Object.assign(copy, defaults, data.values)
      applyContent()
      for (const key of Object.keys(defaults)) form.elements.namedItem(key).value = copy[key]
      status.textContent = "Saved"
    } catch (err) {
      status.textContent = err.message
    } finally {
      button.disabled = false
    }
  }
  form.oninput = () => (form.querySelector("output").textContent = "Unsaved changes")
}

// Keep the banner height consistent even when a pack title spans several lines.
function fitTitle() {
  const hero = document.querySelector("main .hero")
  const title = hero?.querySelector("h1")
  if (!title) return
  title.style.fontSize = ""
  hero.style.minHeight = ""
  let size = parseFloat(getComputedStyle(title).fontSize)
  const padding = parseFloat(getComputedStyle(hero).paddingTop) * 2
  const needed = () =>
    [...hero.children].reduce(
      (sum, el) => sum + el.offsetHeight + parseFloat(getComputedStyle(el).marginTop),
      padding,
    )
  while (needed() > hero.clientHeight + 2 && size > 20) {
    size -= 2
    title.style.fontSize = size + "px"
  }
  if (needed() > hero.clientHeight + 2) hero.style.minHeight = needed() + "px"
}
let fitFrame
function scheduleFit() {
  cancelAnimationFrame(fitFrame)
  fitFrame = requestAnimationFrame(fitTitle)
}
window.addEventListener("resize", scheduleFit)
document.addEventListener("DOMContentLoaded", () => {
  new MutationObserver(scheduleFit).observe(document.querySelector("main"), {
    childList: true,
    subtree: true,
  })
  document.fonts.ready.then(scheduleFit)
  scheduleFit()
})
