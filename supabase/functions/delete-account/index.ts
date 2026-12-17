// Deletes the signed-in person's account and their data (App Store
// guideline 5.1.1(v)). Store subscriptions can't be cancelled from here; the
// app tells organizers to cancel in the App Store or Google Play.
//
// Deploy:  npx supabase functions deploy delete-account --no-verify-jwt
// (the function checks the session itself)

import { admin } from "../_shared/admin.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

async function removeFolder(bucket: string, circleId: string) {
  // Photos live at <circle_id>/<file>.
  for (;;) {
    const { data, error } = await admin.storage.from(bucket).list(circleId, { limit: 100 });
    if (error) throw error;
    if (!data?.length) return;
    const { error: removeError } = await admin.storage.from(bucket).remove(data.map((f) => `${circleId}/${f.name}`));
    if (removeError) throw removeError;
    if (data.length < 100) return;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  const token = req.headers.get("Authorization")?.replace(/^Bearer /, "");
  const { data, error } = token ? await admin.auth.getUser(token) : { data: null, error: true };
  const user = data?.user;
  if (error || !user) return Response.json({ error: "Sign in first." }, { status: 401, headers: cors });

  try {
    // Work out the photo folders first and remove them before the rows, so a
    // retry after a failed removal still finds them.
    const { data: owned, error: ownedError } = await admin.from("circles").select("id").eq("organizer_id", user.id);
    if (ownedError) throw ownedError;
    const { data: checksIn, error: checksInError } = await admin
      .from("circle_members")
      .select("circle_id")
      .eq("user_id", user.id)
      .eq("role", "parent")
      .neq("status", "removed");
    if (checksInError) throw checksInError;
    const ownedIds = (owned ?? []).map((c: { id: string }) => c.id);
    const photoIds = [...new Set([...ownedIds, ...(checksIn ?? []).map((m: { circle_id: string }) => m.circle_id)])];

    for (const circleId of photoIds) await removeFolder("checkin-photos", circleId);
    // A circle's welcome photo goes only with the circle itself, not when the
    // person who checks in leaves it.
    for (const circleId of ownedIds) await removeFolder("welcome-photos", circleId);

    const { error: dataError } = await admin.rpc("delete_account_data", { p_user: user.id });
    if (dataError) throw dataError;
    const { error: deleteError } = await admin.auth.admin.deleteUser(user.id);
    if (deleteError) throw deleteError;
    return Response.json({ deleted: true }, { headers: cors });
  } catch (e) {
    console.error(e);
    return Response.json({ error: "Couldn't delete the account. Try again." }, { status: 500, headers: cors });
  }
});
