// POST /api/admin/save   { packs: [...], categories: [...] }
// Only users whose session has isAdmin (i.e. they hold an admin role
// in the Discord server) can write.

import { verifySession, getCookie, isLiveAdmin } from "../../_lib/session.js";

export async function onRequestPost({ request, env }) {
  const token = getCookie(request, "session");
  const payload = await verifySession(token, env.SESSION_SECRET);

  if (!payload || !(await isLiveAdmin(payload, env))) {
    return new Response(JSON.stringify({ error: "forbidden" }), {
      status: 403,
      headers: { "Content-Type": "application/json" },
    });
  }

  if (!env.SCENEAGB_KV) {
    return new Response(
      JSON.stringify({ error: "KV storage not configured — see SETUP.md" }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }

  let body;
  try {
    body = await request.json();
  } catch (e) {
    return new Response(JSON.stringify({ error: "bad json" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const packs = Array.isArray(body.packs) ? body.packs : null;
  const categories = Array.isArray(body.categories) ? body.categories : null;
  const exclusivePacks = Array.isArray(body.exclusivePacks) ? body.exclusivePacks : [];
  const exclusiveCategories = Array.isArray(body.exclusiveCategories) ? body.exclusiveCategories : [];
  const baseVersion = Number.isFinite(+body.baseVersion) ? +body.baseVersion : -1;

  // ---- concurrent-edit guard: if someone saved since this admin loaded,
  //      refuse and hand back the current data so the client can merge ----
  const currentVersion = parseInt((await env.SCENEAGB_KV.get("site-version")) || "0", 10);
  if (baseVersion !== currentVersion) {
    const cur = async (k) => (await env.SCENEAGB_KV.get(k, "json")) || [];
    return new Response(JSON.stringify({
      conflict: true,
      version: currentVersion,
      packs: await cur("packs"),
      categories: await cur("categories"),
      exclusivePacks: await cur("exclusive-packs"),
      exclusiveCategories: await cur("exclusive-categories"),
    }), { status: 409, headers: { "Content-Type": "application/json" } });
  }

  if (body.repair) {
    const { id, exclusive, link } = body.repair;
    if (request.headers.get("Origin") !== new URL(request.url).origin) return Response.json({}, {status:403});
    if (typeof link !== "string" || link.length > 500 || !/^https:\/\//i.test(link) || !URL.canParse(link))
      return Response.json({error:"Enter a valid HTTPS link."}, {status:400});
    const key = exclusive ? "exclusive-packs" : "packs";
    const list = await env.SCENEAGB_KV.get(key, "json");
    const pack = list?.find(p => String(p.id || p.img) === id);
    if (!pack) return Response.json({error:"Pack unavailable"}, {status:404});
    pack.link = link;
    await env.SCENEAGB_KV.put(key, JSON.stringify(list));
    await env.SCENEAGB_KV.put("site-version", String(currentVersion + 1));
    return Response.json({ok:true, version:currentVersion+1});
  }

  if (body.edit) {
    const respond = (error, status = 400) => Response.json({error}, {status});
    if (request.headers.get("Origin") !== new URL(request.url).origin) return respond("Invalid origin",403);
    const {id, title, size, link, exclusive, res, tags} = body.edit;
    if (![title,size,link,res,tags].every(x => typeof x === "string") ||
        !title.trim() || !/^https:\/\//i.test(link) || title.length>120 || link.length>500 ||
        size.length>20 || res.length>20) return respond("Check the title and HTTPS download link");
    const key = exclusive ? "exclusive-packs" : "packs";
    const list = await env.SCENEAGB_KV.get(key,"json");
    const pack = list?.find(p => p.id === id);
    if (!pack) return respond("Pack unavailable. Reload and try again.",404);
    const labels = tags.split(",").map(t=>t.trim()).filter(Boolean);
    if (labels.length>10 || labels.some(t=>t.length>40)) return respond("Use up to 10 tags of 40 characters each");
    Object.assign(pack,{title:title.trim(),size,link,res,tags:labels,updated:Date.now()});
    await env.SCENEAGB_KV.put(key,JSON.stringify(list));
    await env.SCENEAGB_KV.put("site-version",String(currentVersion+1));
    return Response.json({pack,version:currentVersion+1});
  }

  if (!packs || !categories) {
    return new Response(JSON.stringify({ error: "packs and categories must be arrays" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  // sanitise: keep only known fields, cap sizes
  const hashId = (s) => {
    let x = 5381;
    for (let i = 0; i < s.length; i++) x = ((x << 5) + x + s.charCodeAt(i)) >>> 0;
    return "h" + x.toString(36);
  };
  const cleanPack = (p) => ({
    id: String(p.id || hashId((p.img || "") + "|" + (p.link || ""))).slice(0, 40),
    img: String(p.img || "").slice(0, 300),
    link: String(p.link || "").slice(0, 500),
    title: String(p.title || "").slice(0, 120),
    category: String(p.category || "").slice(0, 60),
    tags: (Array.isArray(p.tags) ? p.tags : []).slice(0, 10).map((t) => String(t).slice(0, 40)),
    also: (Array.isArray(p.also) ? p.also : []).slice(0, 10).map((a) => String(a).slice(0, 60)),
    ...Object.fromEntries(["fps","duration","videos","format","year"].map(k=>[k,String(p[k]||"").slice(0,40)])),
    hidden: ["fps","duration","videos","format","year","res","size","updated"].filter(k=>Array.isArray(p.hidden)&&p.hidden.includes(k)),
    video: /^https:\/\//i.test(p.video||"") ? String(p.video).slice(0,1000) : "",
    updated: Number.isFinite(new Date(Number(p.updated)).getTime()) ? Number(p.updated) : 0,
    res: String(p.res || "").slice(0, 20),
    size: String(p.size || "").slice(0, 20),
    added: Number(p.added) || 0,
  });
  const cleanPacks = packs.slice(0, 500).map(cleanPack).filter((p) => p.img && p.link);
  const cleanExclusivePacks = exclusivePacks.slice(0, 500).map(cleanPack).filter((p) => p.img && p.link);

  const cleanCats = (arr) => arr.slice(0, 50).map((c) => {
    if (typeof c === "string") return { id: "h" + c.slice(0, 30), name: c.slice(0, 60), img: "" };
    return {
      id: String(c.id || ("c-" + (c.name || ""))).slice(0, 70),
      name: String(c.name || "").slice(0, 60),
      img: String(c.img || "").slice(0, 300),
      added: Number(c.added) || 0,
    };
  }).filter((c) => c.name);
  const cleanCategories = cleanCats(categories);
  const cleanExclusiveCategories = cleanCats(exclusiveCategories);

  const records = [
    ["packs", cleanPacks], ["categories", cleanCategories],
    ["exclusive-packs", cleanExclusivePacks], ["exclusive-categories", cleanExclusiveCategories],
  ];
  const existing = await Promise.all(records.map(([key]) => env.SCENEAGB_KV.get(key)));
  let newVersion = currentVersion;
  for (const [index, [key, data]] of records.entries()) {
    const value = JSON.stringify(data);
    if (value === existing[index]) continue;
    await env.SCENEAGB_KV.put(key, value);
    newVersion = currentVersion + 1;
  }
  if (newVersion !== currentVersion) await env.SCENEAGB_KV.put("site-version", String(newVersion));

  return new Response(JSON.stringify({ ok: true, saved: cleanPacks.length, version: newVersion }), {
    headers: { "Content-Type": "application/json" },
  });
}
