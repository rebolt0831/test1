;(() => {
  const $ = (id) => document.getElementById(id)
  const page = document.body.dataset.page || "archive"
  document.addEventListener(
    "load",
    (event) => {
      if (event.target.matches?.("#app img")) event.target.classList.add("loaded")
    },
    true,
  )
  window.discordIcon = `<svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
            <path
              d="M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.058a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128c.126-.094.252-.192.372-.291a.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.099.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"
            /></svg>`
  const markup = `<header>
      <button
        id="menu"
        aria-label="Open menu"
        aria-controls="drawer"
        aria-expanded="false"
        onclick="toggleMenu(true)"
      >
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          stroke="currentColor"
          stroke-width="2"
          aria-hidden="true"
        >
          <path d="M2 5h20M2 12h20M2 19h20" />
        </svg>
      </button>
      <a class="brand" href="#home">sceneagb</a>
      <nav id="navigation">
        <a href="#home">Home</a><a href="#browse">Browse</a><a href="#library">My library</a
        ><a href="#requests">Requests</a><a href="#showcase">Showcase</a
        ><a href="/exclusive/">Exclusive</a><a href="/about/">About</a>
      </nav>
      <div class="row">
        <a id="account" href="/auth/login?redirect=/"
          >${window.discordIcon}<span>Login with Discord</span></a
        ><button id="theme" aria-label="Switch to light mode" onclick="theme()">
          <svg class="sun" aria-hidden="true" viewBox="0 0 24 24">
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
          </svg>
          <svg class="moon" aria-hidden="true" viewBox="0 0 24 24">
            <path d="M21 13A9 9 0 0 1 11 3a9.1 9.1 0 1 0 10 10Z" />
          </svg>
        </button>
      </div>
    </header>
    <dialog id="drawer" aria-label="Site navigation">
      <div class="split">
        <span class="brand">sceneagb</span
        ><button autofocus aria-label="Close menu" onclick="toggleMenu(false)">✕</button>
      </div>
    </dialog>
`
  document.currentScript.insertAdjacentHTML(
    "beforebegin",
    page === "archive" ? markup : markup.replaceAll('href="#', 'href="/#'),
  )
  $("account").href = "/auth/login?redirect=" + encodeURIComponent(location.pathname)
  function toggleMenu(open) {
    const drawer = $("drawer")
    if (open && !drawer.open) {
      drawer.append($("navigation"))
      drawer.showModal()
    } else if (!open && drawer.open) {
      const finish = () => {
        drawer.classList.remove("closing")
        drawer.close()
        document.querySelector("header .row").before($("navigation"))
        $("menu").setAttribute("aria-expanded", "false")
      }
      if (matchMedia("(max-width:760px) and (prefers-reduced-motion:no-preference)").matches) {
        if (drawer.classList.contains("closing")) return
        drawer.classList.add("closing")
        drawer
          .animate(
            [{ transform: getComputedStyle(drawer).transform }, { transform: "translateX(-100%)" }],
            { duration: 285, easing: "cubic-bezier(.4,0,.25,1)" },
          )
          .finished.then(finish, finish)
        return
      }
      finish()
    }
    $("menu").setAttribute("aria-expanded", String(drawer.open))
  }
  function theme(toggle = true) {
    if (toggle) document.body.classList.toggle("light")
    const light = document.body.classList.contains("light")
    $("theme").setAttribute("aria-label", light ? "Switch to dark mode" : "Switch to light mode")
    document.documentElement.classList.toggle("light", light)
    if ($("footerLogo")) $("footerLogo").src = light ? "/images/logo-light.png" : "/images/logo.png"
    try {
      localStorage.setItem("sceneagb-theme", light ? "light" : "dark")
    } catch {}
  }

  window.theme = theme
  window.toggleMenu = toggleMenu
  document.querySelector("header .brand").addEventListener("click", () => {
    if (page === "archive" && location.hash === "#home") scrollTo(0, 0)
  })
  document.addEventListener("DOMContentLoaded", () => {
    theme(false)
    document
      .querySelector(".about-copy .joinDiscord")
      ?.insertAdjacentHTML("beforeend", window.discordIcon)
  })
  try {
    if (localStorage.getItem("sceneagb-theme") === "light") theme()
  } catch {}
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
  if (page !== "archive") document.querySelector('nav a[href="/' + page + '/"]')?.classList.add("on")
  $("navigation").addEventListener("click", () => toggleMenu(false))

  const animatedPlates = matchMedia("(prefers-reduced-motion: no-preference)")
  let alphaSupport
  function supportsPlateTransparency() {
    if (!matchMedia("(pointer: coarse), (hover: none), (max-width: 760px)").matches) return true
    // A 16px VP9 sample with a transparent left half and an opaque right half.
    // Checking both sides avoids treating a blank canvas as successful decoding.
    return alphaSupport ??= new Promise(resolve => {
      const sample = document.createElement("video")
      sample.muted = sample.playsInline = true
      sample.preload = "auto"
      const timer = setTimeout(() => finish(false), 2500)
      function finish(ok) {
        clearTimeout(timer)
        sample.onloadeddata = sample.onerror = null
        sample.removeAttribute("src")
        sample.load()
        resolve(ok)
      }
      sample.onerror = () => finish(false)
      sample.onloadeddata = () => {
        try {
          const canvas = document.createElement("canvas")
          canvas.width = canvas.height = 16
          const ctx = canvas.getContext("2d")
          ctx.drawImage(sample, 0, 0)
          const pixels = ctx.getImageData(0, 8, 16, 1).data
          finish(pixels[2 * 4 + 3] < 10 && pixels[13 * 4 + 3] > 245)
        } catch { finish(false) }
      }
      sample.src = "data:video/webm;base64,GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAJVEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHWTbuMU6uEElTDZ1OsggEnTbuMU6uEHFO7a1OsggI/7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsCrXsYMPQkBNgIxMYXZmNjIuMy4xMDBXQYxMYXZmNjIuMy4xMDBEiYhAaQAAAAAAABZUrmvMrgEAAAAAAABD14EBc8WIXGoWCi7LRtKcgQAitZyDdW5kiIEAhoVWX1ZQOYOBASPjg4QF9eEA4JSwgRC6gRCagQJTwIEBVbCEVbmBARJUw2dAf3Nzn2PAgGfImUWjh0VOQ09ERVJEh4xMYXZmNjIuMy4xMDBzc9pjwItjxYhcahYKLstG0mfIpUWjh0VOQ09ERVJEh5hMYXZjNjIuMTEuMTAwIGxpYnZweC12cDlnyKFFo4hEVVJBVElPTkSHkzAwOjAwOjAwLjIwMDAwMDAwMAAfQ7Z1QI3ngQCg1aGmgQAAAIJJg0IAAPAA9gA4JBwYSgAAICAAUWB///8h9v///xlca2B1oaqmqO6BAaWjgkmDQgAA8AD2ADgkHBhKAAAgIABXR///9PKBCB//+nQAAACgsaGTgQBkAIYAQJKcAFAAAAMgAABCQHWhlqaU7oEBpY+GAECSnABQAAADIAAAQkD7gZwcU7trkbuPs4EAt4r3gQHxggGs8IED"
    })
  }
  function renderAppearance(profile, me) {
    animatedPlates.onchange = () => renderAppearance(profile, me)
    const summary = profile.querySelector("summary")
    const frame = document.createElement("span")
    frame.className = "avatar-frame"
    frame.innerHTML = '<span class="avatar"></span>'
    summary.querySelector(".avatar-frame").replaceWith(frame)
    const avatar = frame.firstChild
    const name = me.displayName || me.username
    profile.querySelector(".username").textContent = name
    avatar.textContent = Array.from(name)[0].toUpperCase()
    if (me.serverAvatar || me.avatar) {
      const image = new Image()
      image.alt = ""
      image.onload = () => avatar.replaceChildren(image)
      const mainAvatar = me.avatar?.replace(/(\/a_[a-f0-9]+)\.png/i, "$1.gif")
      if (me.serverAvatar && mainAvatar) image.onerror = () => {
        image.onerror = null
        image.src = mainAvatar
      }
      image.src = me.serverAvatar || mainAvatar
    }
    if (me.avatarDecoration && /^[\w-]+$/.test(me.avatarDecoration)) {
      const decoration = new Image()
      decoration.alt = ""
      decoration.className = "avatar-decoration"
      decoration.onload = () => avatar.after(decoration)
      decoration.src = `https://cdn.discordapp.com/avatar-decoration-presets/${me.avatarDecoration}.png?size=128`
    }
    summary.querySelector(".nameplate video")?.pause()
    summary.querySelector(".nameplate")?.remove()
    const plate = me.nameplate
    if (!/^nameplates\/(?:[\w-]+\/)+$/.test(plate?.asset)) return
    const base = "https://cdn.discordapp.com/assets/collectibles/" + plate.asset
    const backdrop = document.createElement("span")
    backdrop.className = "nameplate"
    backdrop.setAttribute("aria-hidden", "true")
    backdrop.dataset.palette = String(plate.palette || "").toLowerCase()
    const still = new Image()
    still.alt = ""
    still.onload = async () => {
      if (!frame.isConnected) return
      backdrop.append(still)
      summary.prepend(backdrop)
      if (!animatedPlates.matches) return
      const mobile = matchMedia("(pointer: coarse), (hover: none), (max-width: 760px)").matches
      const hasWebp = /^[a-f0-9]{64}$/.test(plate.webp)
      function converted(attempt = 0) {
        if (!hasWebp || !backdrop.isConnected) return
        const image = new Image()
        image.alt = ""
        image.onload = () => {
          if (backdrop.isConnected) backdrop.replaceChildren(image)
        }
        image.onerror = () => {
          if (attempt < 2) setTimeout(() => converted(attempt + 1), 60000)
        }
        image.src = "/r2/nameplates/" + plate.webp + ".webp"
      }
      if (mobile && hasWebp) return converted()
      if (!(await supportsPlateTransparency()) || !backdrop.isConnected) return
      const video = document.createElement("video")
      video.defaultMuted = video.muted = video.loop = video.playsInline = video.autoplay = true
      video.onplaying = () => { still.hidden = true }
      video.onpause = () => { still.hidden = false }
      const fallback = () => {
        still.hidden = false
        video.remove()
        converted()
      }
      video.onerror = fallback
      video.src = base + "asset.webm"
      backdrop.append(video)
      video.play().catch(fallback)
    }
    still.src = base + "static.png"
  }

  function syncAppearance(profile, me) {
    const key = "discord-appearance-" + me.id
    const interval = 30 * 60 * 1000
    let cached, timer, loading = false, stopped = false
    function readShared() {
      try {
        const data = JSON.parse(localStorage.getItem(key))
        const login = cached?.loginAt || me.loginAt || 0
        if (data?.id === me.id && Number.isFinite(data.checked) && data.checked <= Date.now() &&
            ((data.loginAt || 0) > login || ((data.loginAt || 0) === login &&
              data.checked > (cached?.checked || 0)))) apply(data)
      } catch { /* Use the in-memory timer when browser storage is disabled. */ }
    }
    function apply(data) {
      const previous = cached
      const { displayName, serverAvatar, avatar, avatarDecoration, nameplate, checked, loginAt } = data
      cached = { id: me.id, displayName, serverAvatar, avatar, avatarDecoration, nameplate, checked, loginAt }
      if (!previous || displayName !== previous.displayName || serverAvatar !== previous.serverAvatar || avatar !== previous.avatar ||
          avatarDecoration !== previous.avatarDecoration ||
          JSON.stringify(nameplate) !== JSON.stringify(previous.nameplate))
        renderAppearance(profile, { ...me, ...cached })
    }
    const remaining = () => (cached?.checked || 0) + interval - Date.now()
    async function checkOnce() {
      // A different tab may have refreshed while this one was waiting for the lock.
      readShared()
      if (document.hidden || remaining() > 0) return
      let data = cached || me
      try {
        const res = await fetch("/api/me?avatar", { cache: "no-store", signal: AbortSignal.timeout(15000) })
        if (res.ok) {
          data = await res.json()
          if (data.id !== me.id) {
            stopped = true
            return
          }
        }
      } catch { /* Keep the last appearance and share the retry delay too. */ }
      readShared()
      if ((cached?.loginAt || 0) > (data.loginAt || 0)) return
      apply({ ...data, checked: Date.now() })
      try { localStorage.setItem(key, JSON.stringify(cached)) } catch {}
    }
    async function refreshAppearance() {
      clearTimeout(timer)
      if (document.hidden || loading || stopped) return
      readShared()
      if (remaining() <= 0) {
        loading = true
        try {
          if (navigator.locks) await navigator.locks.request(key, checkOnce)
          else await checkOnce()
        } finally { loading = false }
      }
      if (!document.hidden && !stopped)
        timer = setTimeout(refreshAppearance, Math.max(1, remaining()))
    }
    readShared()
    // The callback already fetched fresh Discord data. Start the shared timer there.
    if (!cached && me.loginAt) {
      apply({ ...me, checked: Math.min(Date.now(), me.loginAt) })
      try { localStorage.setItem(key, JSON.stringify(cached)) } catch {}
    }
    if (!cached) renderAppearance(profile, me)
    window.addEventListener("storage", event => {
      if (event.key === key) refreshAppearance()
    })
    document.addEventListener("visibilitychange", refreshAppearance)
    refreshAppearance()
  }

  function showProfile(me) {
    const profile = document.createElement("details")
    profile.className = "profile"
    profile.innerHTML =
      '<summary><span class="avatar-frame"></span><span class="username"></span></summary><a href="/auth/logout">Log out</a>'
    $("account").replaceWith(profile)
    syncAppearance(profile, me)
    const summary = profile.querySelector("summary")
    const logout = profile.querySelector("a")
    let slide
    function setOpen(open) {
      if (open === (profile.open && !logout.inert)) return
      logout.inert = !open
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
        slide?.cancel()
        slide = null
        profile.classList.remove("closing")
        profile.open = open
        return
      }
      profile.open = true
      profile.classList.toggle("closing", !open)
      if (slide) {
        slide.reverse()
        return
      }
      slide = logout.animate(
        [{ opacity: 0, transform: "translateY(-8px)" }, { opacity: 1, transform: "translateY(0)" }],
        { duration: 210, easing: "ease-out", direction: open ? "normal" : "reverse" },
      )
      slide.onfinish = () => {
        profile.open = !logout.inert
        profile.classList.remove("closing")
        slide = null
      }
    }
    summary.addEventListener("click", event => {
      event.preventDefault()
      setOpen(!profile.open || logout.inert)
    })
    document.addEventListener("click", (event) => {
      if (!profile.contains(event.target)) setOpen(false)
    })
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && profile.open) {
        setOpen(false)
        summary.focus()
      }
    })
    window.addEventListener("hashchange", () => setOpen(false))
    if (me.isAdmin || me.role) {
      const admin = document.createElement("a")
      admin.href = "/admin/"
      admin.textContent = "Admin"
      if (page === "admin") admin.className = "on"
      $("navigation").append(admin)
    }
  }
  window.accountReady = fetch("/api/me", { cache: "no-store" })
    .then((r) => r.json())
    .catch(() => ({}))
    .then((me) => {
      if (me.loggedIn) showProfile(me)
      return me
    })
})()
