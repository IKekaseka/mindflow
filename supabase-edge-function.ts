// Supabase Edge Function: gemini-proxy
// В Supabase -> Edge Functions -> Secrets добавьте: GEMINI_KEYS = ключ1,ключ2,ключ3

import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { prompt, systemPrompt } = await req.json();
    const rawKeys = Deno.env.get("GEMINI_KEYS") || "";
    const keys = rawKeys
      .split(/[\n,;]+/)
      .map((k) => k.replace(/[^\x21-\x7E]/g, "").trim())
      .filter(Boolean);

    if (!keys.length) {
      return new Response(JSON.stringify({ error: "GEMINI_KEYS secret is not configured" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let lastStatus = 500;
    let lastDetail = "";

    for (const key of keys) {
      const url = "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent";
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": key,
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: `${systemPrompt || ""}\n\nЗадача: ${prompt}` }] }],
        }),
      });

      if (!res.ok) {
        lastStatus = res.status;
        lastDetail = await res.text();
        continue;
      }

      const data = await res.json();
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
      return new Response(JSON.stringify({ text }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Gemini API error", status: lastStatus, detail: lastDetail }), {
      status: lastStatus,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
