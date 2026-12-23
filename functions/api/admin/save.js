import {changes,commit} from "../../_lib/journal.js";
import { verifySession, getCookie, liveRole } from "../../_lib/session.js";

const stats = ["fps","duration","videos","format","year"];
const visibility = [...stats,"res","size","updated"];
const week = 7 * 86400000;

export async function onRequestPost(ctx) {
  try { return await handle(ctx) }
  catch(error) {
    console.error("Catalogue operation failed",error.name)
    return Response.json({error:"Could not confirm the operation. Wait a minute and reload before retrying."},{status:503})
  }
}

async function handle({ request, env }) {
  const token = getCookie(request, "session");
  const payload = await verifySession(token, env.SESSION_SECRET);

  const role = await liveRole(payload,env);
  if (!role || request.headers.get("Origin") !== new URL(request.url).origin) {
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

  if (role==="creator" && (body.edit || body.repair)) return Response.json({}, {status:403});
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
    const before = {...pack};
    pack.link = link;
    const version = await commit(env,payload,currentVersion,[[key,list]],changes(key,[before],[pack]));
    return Response.json({ok:true, version});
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
    const before = {...pack};
    const edit = body.edit;
    for (const field of stats) {
      if (!(field in edit)) continue;
      if (typeof edit[field] !== "string" || edit[field].length > 40) return respond("Check the optional fields.");
      pack[field] = edit[field].trim();
    }
    if (Array.isArray(edit.hidden)) pack.hidden = visibility.filter(k=>edit.hidden.includes(k));
    if ("updated" in edit) {
      if (!Number.isSafeInteger(edit.updated) || !Number.isFinite(new Date(edit.updated).getTime()))
        return respond("Check the last updated date.");
      pack.updated = edit.updated;
    }
    if (edit.highlight === false) delete pack.highlightedAt;
    if (edit.highlight === true && !(pack.highlightedAt > Date.now() - week)) pack.highlightedAt = Date.now();
    Object.assign(pack,{title:title.trim(),size,link,res,tags:labels});
    const version = await commit(env,payload,currentVersion,[[key,list]],changes(key,[before],[pack]));
    return Response.json({pack,version});
  }

  if (!packs || !categories || !Array.isArray(body.exclusivePacks) || !Array.isArray(body.exclusiveCategories)) {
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
    unlisted: p.unlisted === true,
    id: String(p.id || hashId((p.img || "") + "|" + (p.link || ""))).slice(0, 40),
    img: String(p.img || "").slice(0, 300),
    link: String(p.link || "").slice(0, 500),
    title: String(p.title || "").slice(0, 120),
    category: String(p.category || "").slice(0, 60),
    tags: (Array.isArray(p.tags) ? p.tags : []).slice(0, 10).map((t) => String(t).slice(0, 40)),
    also: (Array.isArray(p.also) ? p.also : []).slice(0, 10).map((a) => String(a).slice(0, 60)),
    ...Object.fromEntries(stats.map(k=>[k,String(p[k]||"").slice(0,40)])),
    hidden: visibility.filter(k=>Array.isArray(p.hidden)&&p.hidden.includes(k)),
    ...(Number.isSafeInteger(p.highlightedAt) && p.highlightedAt > 0 ? {highlightedAt:Math.min(p.highlightedAt,Date.now())} : {}),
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
      unlisted: c.unlisted === true,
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
  const writes=[], events=[];
  for (const [key,items] of records) {
    const isPack=key.endsWith("packs");
    const source=({packs,categories,"exclusive-packs":exclusivePacks,"exclusive-categories":exclusiveCategories})[key];
    const stored=await env.SCENEAGB_KV.get(key,"json") || [];
    // Older editors load the public lists and could save a filtered list as a deletion.
    if (!body.fullCatalogue && stored.some(item=>item.unlisted))
      return Response.json({error:"Reload the admin panel to include hidden items."},{status:400});
    const before=isPack ? stored.map(cleanPack) : cleanCats(stored);
    if (source.length!==items.length || new Set(items.map(p=>p.id)).size!==items.length)
      return Response.json({error:"Check for incomplete items, duplicate IDs or catalogue limits."},{status:400});
    const delta=changes(key,before,items);
    if (!delta.length) continue;
    const visibilityOnly = role==="admin" && delta.every(e=>e.operation==="Edited" && e.fields.length===1 && e.fields[0]==="unlisted");
    if ((!isPack && role!=="owner" && !visibilityOnly) || (role==="creator" && delta.some(e=>e.operation!=="Added")))
      return Response.json({error:"Insufficient permissions"},{status:403});
    if(isPack){
      const cats=key==="packs"?cleanCategories:cleanExclusiveCategories;
      const valid=name=>!name || cats.some(c=>c.name===name);
      for(const p of items){
        const old=before.find(o=>o.id===p.id);
        if(role==="creator" && !old && (p.highlightedAt || p.unlisted))return Response.json({error:"Insufficient permissions"},{status:403});
        if(!old && !/^[a-zA-Z0-9_-]+$/.test(p.id))return Response.json({error:"Invalid pack ID."},{status:400});
        if(old?.link!==p.link && (!/^https:\/\//i.test(p.link)||!URL.canParse(p.link)))
          return Response.json({error:"Provide a valid HTTPS download link."},{status:400});
        if(role!=="owner" && [p.category,...p.also].some(name=>!valid(name)&&![old?.category,...(old?.also||[])].includes(name)))
          return Response.json({error:"Choose an existing category."},{status:403});
      }
    }
    // Preserve original records verbatim for unchanged entries and recovery.
    const originals=new Map(before.map((p,i)=>[p.id,stored[i]]));
    for(const e of delta) if(e.snapshot)e.snapshot.pack=originals.get(e.id);
    const modified=new Set(delta.filter(e=>["Added","Edited"].includes(e.operation)).map(e=>e.id));
    writes.push([key,items.map(p=>modified.has(p.id)?p:originals.get(p.id))]);
    events.push(...delta);
  }
  const version=events.length ? await commit(env,payload,currentVersion,writes,events) : currentVersion;
  return Response.json({ok:true,saved:cleanPacks.length,version});
}
