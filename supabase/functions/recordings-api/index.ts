import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Missing Authorization header" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_ANON_KEY") ?? "",
      { global: { headers: { Authorization: authHeader } } }
    );

    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (req.method === "GET") {
      const { data, error } = await supabase
        .from("recordings")
        .select("*")
        .order("created_at", { ascending: false });

      if (error) throw error;
      return new Response(JSON.stringify({ recordings: data }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (req.method === "POST") {
      const body = await req.json();
      const { data, error } = await supabase
        .from("recordings")
        .insert({
          user_id: user.id,
          title: String(body.title ?? "Untitled Recording").slice(0, 100),
          quality: String(body.quality ?? "1080p"),
          width: Number(body.width ?? 0),
          height: Number(body.height ?? 0),
          fps: Number(body.fps ?? 30),
          format: String(body.format ?? "mp4"),
          duration_seconds: Number(body.duration_seconds ?? 0),
          size_bytes: Number(body.size_bytes ?? 0),
          mime_type: String(body.mime_type ?? "video/mp4"),
          file_name: String(body.file_name ?? "recording.mp4").slice(0, 120),
          local_file_path: body.local_file_path ?? null,
          storage_path: body.storage_path ?? null,
          is_backed_up: Boolean(body.is_backed_up ?? false),
        })
        .select()
        .single();

      if (error) throw error;
      return new Response(JSON.stringify({ recording: data }), {
        status: 201,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
