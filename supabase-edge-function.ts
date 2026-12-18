// Supabase Edge Function: gemini-proxy
// Каскад по качеству: 1. Gemini -> 2. OpenRouter (DeepSeek) -> 3. Groq (Llama 3.3 70B)
// В Supabase -> Edge Functions -> Secrets добавьте:
//   GEMINI_KEYS     = ключ1,ключ2,...
//   OPENROUTER_KEYS = ключ1,ключ2,... (необязательно, резерв #1)
//   GROQ_KEYS       = ключ1,ключ2,... (необязательно, резерв #2)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function parseKeys(envName: string): string[] {
  const raw = Deno.env.get(envName) || "";
  return raw
    .split(/[\n,;]+/)
    .map((k) => k.replace(/[^\x21-\x7E]/g, "").trim())
    .filter(Boolean);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { prompt, systemPrompt, youtubeUrl } = await req.json();
    const geminiKeys = parseKeys("GEMINI_KEYS");
    const openRouterKeys = parseKeys("OPENROUTER_KEYS");
    const groqKeys = parseKeys("GROQ_KEYS");

    if (!geminiKeys.length && !openRouterKeys.length && !groqKeys.length) {
      return new Response(
        JSON.stringify({ error: "No AI provider secrets configured (GEMINI_KEYS / OPENROUTER_KEYS / GROQ_KEYS)" }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    let lastStatus = 500;
    let lastDetail = "";

    // 1. Gemini (основной — лучший русский язык, логика и YouTube file_uri)
    for (const key of geminiKeys) {
      try {
        const url = "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent";
        const parts: Record<string, unknown>[] = [];
        if (youtubeUrl && typeof youtubeUrl === "string") {
          parts.push({ file_data: { file_uri: youtubeUrl } });
        }
        parts.push({ text: `${systemPrompt || ""}\n\nЗадача: ${prompt}` });
        const res = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": key,
          },
          body: JSON.stringify({
            contents: [{ parts }],
          }),
        });

        if (!res.ok) {
          lastStatus = res.status;
          lastDetail = await res.text();
          continue;
        }

        const data = await res.json();
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
        if (text.trim()) {
          return new Response(JSON.stringify({ text, provider: "gemini" }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      } catch (err) {
        lastDetail = String(err);
      }
    }

    // 2. OpenRouter / DeepSeek (резерв #1)
    for (const key of openRouterKeys) {
      try {
        const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${key}`,
          },
          body: JSON.stringify({
            model: "deepseek/deepseek-chat-v3-0324:free",
            messages: [
              { role: "system", content: systemPrompt || "" },
              { role: "user", content: String(prompt || "") },
            ],
          }),
        });

        if (!res.ok) {
          lastStatus = res.status;
          lastDetail = await res.text();
          continue;
        }

        const data = await res.json();
        const text = data.choices?.[0]?.message?.content || "";
        if (text.trim()) {
          return new Response(JSON.stringify({ text, provider: "openrouter" }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      } catch (err) {
        lastDetail = String(err);
      }
    }

    // 3. Groq / Llama 3.3 70B (резерв #2 — быстрая страховка при лимитах)
    for (const key of groqKeys) {
      try {
        const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${key}`,
          },
          body: JSON.stringify({
            model: "llama-3.3-70b-versatile",
            messages: [
              { role: "system", content: systemPrompt || "" },
              { role: "user", content: String(prompt || "") },
            ],
          }),
        });

        if (!res.ok) {
          lastStatus = res.status;
          lastDetail = await res.text();
          continue;
        }

        const data = await res.json();
        const text = data.choices?.[0]?.message?.content || "";
        if (text.trim()) {
          return new Response(JSON.stringify({ text, provider: "groq" }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      } catch (err) {
        lastDetail = String(err);
      }
    }

    return new Response(JSON.stringify({ error: "All AI providers failed", status: lastStatus, detail: lastDetail }), {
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
