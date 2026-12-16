import { existsSync } from "node:fs"
import { fromPage, source } from "../../functions/_lib/covers.js"

async function tracker(id = "", image) {
  const response = await fetch("https://newsceneagb.pages.dev/api/showcase-check?covers=" + encodeURIComponent(id), {
    method: "POST",
    redirect: "error",
    headers: {
      Authorization: "Bearer " + process.env.SHOWCASE_JWT,
      ...(image && { "Content-Type": image.type }),
    },
    body: image?.bytes,
    signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) throw new Error("Thumbnail tracker HTTP " + response.status)
  return response
}

const queue = (await (await tracker()).json()).filter(({ id, page }) =>
  source(page)?.id === id && !["jpg", "png"].some((ext) => existsSync("images/showcase/" + id + "." + ext)),
)
let restored = 0
async function repair() {
  while (queue.length) {
    const post = source(queue.shift().page)
    const image = await fromPage(post).catch(() => null)
    if (!image) {
      console.warn("::warning::A preview was unavailable. Will retry on the next check.")
      continue
    }
    await tracker(post.id, image)
    restored++
  }
}
await Promise.all([repair(), repair(), repair()])
console.log("Restored " + restored + " missing thumbnails")
