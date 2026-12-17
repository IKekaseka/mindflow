// Supabase Edge Function: gemini-proxy
// В Supabase -> Edge Functions -> Create function -> назовите "gemini-proxy" и вставьте этот код.
// В Supabase -> Edge Functions -> Secrets добавьте: GEMINI_KEYS = ключ1,ключ2,ключ3

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { prompt, systemPrompt } = await req.json();
    const rawKeys = Deno.env.get("GEMINI_KEYS") || "";
    const keys = rawKeys.split(/[\n,;]+/).map((k) => k.trim()).filter(Boolean);

    if (!keys.length) {
      return new Response(JSON.stringify({ error: "GEMINI_KEYS secret is not configured" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    for (const key of keys) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: `${systemPrompt || ""}\n\nЗадача: ${prompt}` }] }],
        }),
      });

      if (res.status === 429 || res.status === 403) continue;
      if (!res.ok) continue;

      const data = await res.json();
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
      return new Response(JSON.stringify({ text }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "All shared keys reached quota" }), {
      status: 429,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
