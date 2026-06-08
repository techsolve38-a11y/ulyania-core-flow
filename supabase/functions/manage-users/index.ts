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

    // Bootstrap: if no admins exist yet, any authenticated user may create the first admin.
    const isBootstrap = action === "create" && payload.role === "admin" && (!existingAdmins || existingAdmins.length === 0);

    if (!isAdmin && !isBootstrap) {
      return new Response(JSON.stringify({ error: "Only admins can manage users" }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }


    if (action === "create") {
      const { email, password, full_name, phone, role } = payload;

      // Create auth user
      const { data: newUser, error: createError } = await supabaseAdmin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name },
      });

      if (createError) {
        return new Response(JSON.stringify({ error: createError.message }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }

      // Create profile
      await supabaseAdmin.from("profiles").insert({
        user_id: newUser.user.id,
        full_name,
        phone: phone || null,
      });

      // Assign role
      await supabaseAdmin.from("user_roles").insert({
        user_id: newUser.user.id,
        role,
      });

      return new Response(JSON.stringify({ success: true, user_id: newUser.user.id }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "list") {
      const { data: profiles } = await supabaseAdmin.from("profiles").select("*");
      const { data: roles } = await supabaseAdmin.from("user_roles").select("*");

      const users = (profiles || []).map(p => {
        const userRole = roles?.find(r => r.user_id === p.user_id);
        return {
          id: p.user_id,
          name: p.full_name || "Unknown",
          role: userRole?.role || "field_officer",
          initials: (p.full_name || "U").split(" ").map((n: string) => n[0]).join("").toUpperCase().slice(0, 2),
          phone: p.phone,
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
