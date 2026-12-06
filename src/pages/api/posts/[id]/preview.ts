import type { APIRoute } from "astro";
import { getConfig } from "../../../../lib/config.ts";
import {
  clearPreviewToken,
  existingPostId,
  setPreviewToken,
} from "../../../../lib/posts.ts";

/** The body is optional and holds one flag; anything bigger is not for this endpoint. */
const MAX_BODY_BYTES = 256;

/**
 * Makes the post's preview link, or returns the one it has. `{"replace": true}`
 * makes a new one and so revokes the old. Signed in and same-origin, like every
 * write under /api (src/middleware.ts).
 */
export const POST: APIRoute = async ({ params, request }) => {
  const id = existingPostId(params.id);
  if (id === undefined) return new Response("Not found", { status: 404 });

  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return new Response("Too large", { status: 413 });
  let replace = false;
  if (text.trim() !== "") {
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return new Response("Invalid JSON", { status: 400 });
    }
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return new Response("Expected a JSON object", { status: 400 });
    }
    replace = (body as Record<string, unknown>).replace === true;
  }

  const token = setPreviewToken(id, replace);
  return Response.json({ url: `${getConfig().blogUrl}/preview/${token}` });
};

/** Turns the link off: the address stops working. Already off is not an error. */
export const DELETE: APIRoute = ({ params }) => {
  const id = existingPostId(params.id);
  if (id === undefined) return new Response("Not found", { status: 404 });
  clearPreviewToken(id);
  return new Response(null, { status: 204 });
};
