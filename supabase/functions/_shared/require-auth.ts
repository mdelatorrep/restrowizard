import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, jsonResponse } from "./cors.ts";

/**
 * Exige un usuario autenticado. Devuelve { userId, token } o una Response 401.
 * Uso: const auth = await requireUser(req); if (auth instanceof Response) return auth;
 */
export async function requireUser(
  req: Request,
): Promise<{ userId: string; token: string } | Response> {
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!jwt) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { data, error } = await supabase.auth.getUser(jwt);
  if (error || !data?.user) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  return { userId: data.user.id, token: jwt };
}

/**
 * Resuelve y autoriza el `ownerId` (user_id del dueño del restaurante) para un usuario autenticado.
 *
 * - Si `requestedOwnerId` viene en el payload: exige que sea el propio `callerId` o que
 *   pertenezca a `team_owner_ids(modules, level)` (de lo contrario devuelve HTTP 403).
 * - Si `requestedOwnerId` no se envía: devuelve el dueño al que pertenece el miembro de equipo
 *   (o `callerId` si el llamante es el propio dueño). Esto permite que gerentes y cajeros
 *   operen sobre los datos de su restaurante en copiloto, pasarelas y alertas.
 */
export async function resolveRestaurantOwner(
  req: Request,
  callerId: string,
  requestedOwnerId?: string | null,
  modules: string[] = ["dashboard"],
  level: "read" | "write" | "admin" = "read",
): Promise<{ ownerId: string; isOwner: boolean } | Response> {
  if (requestedOwnerId && requestedOwnerId === callerId) {
    return { ownerId: callerId, isOwner: true };
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const authHeader = req.headers.get("Authorization") ?? "";

  const asCaller = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: owners, error } = await asCaller.rpc("team_owner_ids", {
    _modules: modules,
    _level: level,
  });

  if (error) {
    console.error("[require-auth] team_owner_ids error:", error.message);
    if (requestedOwnerId) {
      return jsonResponse({ error: "Forbidden" }, 403);
    }
    return { ownerId: callerId, isOwner: true };
  }

  const ownerList = ((owners ?? []) as unknown[])
    .map((o) => (typeof o === "string" ? o : (o as { team_owner_ids?: string })?.team_owner_ids))
    .filter((id): id is string => typeof id === "string" && id.length > 0);

  if (requestedOwnerId) {
    if (!ownerList.includes(requestedOwnerId)) {
      return jsonResponse({ error: "Forbidden: no tienes permiso sobre este restaurante" }, 403);
    }
    return { ownerId: requestedOwnerId, isOwner: requestedOwnerId === callerId };
  }

  // Sin requestedOwnerId: si pertenece como equipo a otro dueño, priorizar ese dueño
  const teamOwner = ownerList.find((id) => id !== callerId);
  if (teamOwner) {
    return { ownerId: teamOwner, isOwner: false };
  }

  return { ownerId: callerId, isOwner: true };
}
