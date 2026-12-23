// GET /api/packs
// Public. Returns { packs, categories } from KV storage.
// Falls back to the static packs.json (and empty categories) if KV is empty
// or the KV binding hasn't been set up yet.

import { catalogue, visibleCatalogue } from "../_lib/edge.js"

export async function onRequestGet({ request, env }) {
  let packs = null;
  let categories = [];
  let version = 0;

  try {
    if (env.SCENEAGB_KV) {
      ({ packs, categories = [], version } = await catalogue(request, env.SCENEAGB_KV));
    }
  } catch (e) {
    return Response.json({ error: "Catalogue unavailable" }, { status: 503 });
  }

  if (!packs) {
    try {
      const res = await env.ASSETS.fetch(new URL("/packs.json", request.url));
      packs = await res.json();
    } catch (e) {
      packs = [];
    }
  }

  return new Response(JSON.stringify(visibleCatalogue({ packs, categories, version })), {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}
