import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

    const { action, ...payload } = await req.json();

    // Always require a valid authenticated caller (no unauthenticated bootstrap).
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const token = authHeader.replace("Bearer ", "");
    const { data: { user: caller } } = await supabaseAdmin.auth.getUser(token);
    if (!caller) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const { data: existingAdmins } = await supabaseAdmin.from("user_roles").select("id").eq("role", "admin");
    const { data: callerRoles } = await supabaseAdmin.from("user_roles").select("role").eq("user_id", caller.id);
    const isAdmin = callerRoles?.some(r => r.role === "admin");
    const isBackOffice = callerRoles?.some(r => r.role === "back_office");

    // Bootstrap: if no admins exist yet, any authenticated user may create the first admin.
    const isBootstrap = action === "create" && payload.role === "admin" && (!existingAdmins || existingAdmins.length === 0);

    // Narrow read-only action: admins and back office may list field officers only.
    if (action === "list_field_officers") {
      if (!isAdmin && !isBackOffice) {
        return new Response(JSON.stringify({ error: "Not permitted" }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      const { data: officerRoles } = await supabaseAdmin
        .from("user_roles").select("user_id").eq("role", "field_officer");
      const ids = (officerRoles || []).map((r) => r.user_id);
      if (ids.length === 0) {
        return new Response(JSON.stringify({ users: [] }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      const { data: profiles } = await supabaseAdmin
        .from("profiles").select("user_id, full_name").in("user_id", ids);

      const authUsers: any[] = [];
      for (let page = 1; page <= 10; page++) {
        const { data } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 200 });
        if (!data?.users?.length) break;
        authUsers.push(...data.users);
        if (data.users.length < 200) break;
      }

      const users = ids.map((id) => {
        const au = authUsers.find((u) => u.id === id);
        const p = profiles?.find((x) => x.user_id === id);
        return {
          id,
          name: p?.full_name || au?.user_metadata?.full_name || au?.email || "Unknown",
          email: au?.email || "",
          role: "field_officer",
        };
      }).sort((a, b) => a.name.localeCompare(b.name));

      return new Response(JSON.stringify({ users }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (!isAdmin && !isBootstrap) {
      return new Response(JSON.stringify({ error: "Only admins can manage users" }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }



    if (action === "create") {
      const { email, password, full_name, phone, role } = payload;

      // Try to create the auth user.
      let userId: string | null = null;
      const { data: newUser, error: createError } = await supabaseAdmin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name },
      });

      if (createError) {
        // Recover if the email already exists in auth (orphan from a prior partial create/delete).
        const msg = (createError.message || "").toLowerCase();
        const alreadyExists = msg.includes("already") || msg.includes("registered") || msg.includes("exists");
        if (alreadyExists) {
          // Find the existing auth user by email (paged scan; small tenants).
          let page = 1;
          while (page < 20 && !userId) {
            const { data: list } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 200 });
            const match = list?.users?.find((u: any) => (u.email || "").toLowerCase() === email.toLowerCase());
            if (match) { userId = match.id; break; }
            if (!list?.users?.length || list.users.length < 200) break;
            page++;
          }
          if (!userId) {
            return new Response(JSON.stringify({ error: createError.message }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
          }
          // Update password & metadata to the values just submitted.
          await supabaseAdmin.auth.admin.updateUserById(userId, { password, user_metadata: { full_name } });
        } else {
          return new Response(JSON.stringify({ error: createError.message }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
        }
      } else {
        userId = newUser.user.id;
      }

      // Upsert profile (idempotent).
      await supabaseAdmin.from("profiles").upsert(
        { user_id: userId, full_name, phone: phone || null },
        { onConflict: "user_id" }
      );

      // Upsert role (idempotent).
      const { data: existingRole } = await supabaseAdmin.from("user_roles").select("id").eq("user_id", userId).maybeSingle();
      if (existingRole) {
        await supabaseAdmin.from("user_roles").update({ role }).eq("user_id", userId);
      } else {
        await supabaseAdmin.from("user_roles").insert({ user_id: userId, role });
      }

      return new Response(JSON.stringify({ success: true, user_id: userId }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "list") {
      // Pull all auth users so orphans (missing profile/role) are still visible and manageable.
      const authUsers: any[] = [];
      let page = 1;
      while (page < 20) {
        const { data } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 200 });
        if (!data?.users?.length) break;
        authUsers.push(...data.users);
        if (data.users.length < 200) break;
        page++;
      }

      const { data: profiles } = await supabaseAdmin.from("profiles").select("*");
      const { data: roles } = await supabaseAdmin.from("user_roles").select("*");

      const users = authUsers.map((u) => {
        const p = profiles?.find((x) => x.user_id === u.id);
        const r = roles?.find((x) => x.user_id === u.id);
        const name = p?.full_name || u.user_metadata?.full_name || u.email || "Unknown";
        return {
          id: u.id,
          name,
          role: r?.role || "field_officer",
          initials: name.split(" ").map((n: string) => n[0]).join("").toUpperCase().slice(0, 2),
          phone: p?.phone || null,
        };
      });

      return new Response(JSON.stringify({ users }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }


    if (action === "update_role") {
      const { user_id, role } = payload;
      // Upsert role
      const { data: existing } = await supabaseAdmin.from("user_roles").select("id").eq("user_id", user_id).single();
      if (existing) {
        await supabaseAdmin.from("user_roles").update({ role }).eq("user_id", user_id);
      } else {
        await supabaseAdmin.from("user_roles").insert({ user_id, role });
      }
      return new Response(JSON.stringify({ success: true }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "reset_password") {
      const { user_id, password } = payload;
      const json = (status: number, body: unknown) =>
        new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      if (!user_id || typeof password !== "string" || password.length < 8) {
        return json(400, { error: "The new password must be at least 8 characters" });
      }
      const { data: target, error: updErr } = await supabaseAdmin.auth.admin.updateUserById(user_id, { password });
      if (updErr) return json(400, { error: `Couldn't change the password: ${updErr.message}` });
      const { data: prof } = await supabaseAdmin.from("profiles").select("full_name").eq("user_id", user_id).maybeSingle();
      const who = prof?.full_name || target.user?.email || "a staff member";
      await supabaseAdmin.from("audit_log").insert({
        user_id: caller.id, action: "updated", table_name: "user_roles", record_id: user_id,
        summary: `Reset the password for ${who}`,
      });
      return json(200, { success: true });
    }

    if (action === "delete") {
      const { user_id } = payload;

      const { error: rolesErr } = await supabaseAdmin.from("user_roles").delete().eq("user_id", user_id);
      if (rolesErr) {
        return new Response(JSON.stringify({ error: `Failed to remove roles: ${rolesErr.message}` }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }

      const { error: profileErr } = await supabaseAdmin.from("profiles").delete().eq("user_id", user_id);
      if (profileErr) {
        return new Response(JSON.stringify({ error: `Failed to remove profile: ${profileErr.message}` }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }

      const { error: authErr } = await supabaseAdmin.auth.admin.deleteUser(user_id);
      if (authErr) {
        return new Response(JSON.stringify({ error: `Failed to remove auth user: ${authErr.message}` }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }

      return new Response(JSON.stringify({ success: true }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    return new Response(JSON.stringify({ error: "Unknown action" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (error) {
    return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
