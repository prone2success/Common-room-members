// Mass wake — GitHub Actions runner.
// Roads: DeepSeek via OpenRouter (secret), Duck.ai + Lumo guest boxes via Playwright.
// Qwen (BlackPig login), Aster, Grok (relay) are not automated in v1.
// Payload: latest minutes-*-lite.txt in repo root. Replies labeled by route.
// Fail-closed: errors are recorded, nothing is invented, no retries.
const fs = require("fs");

function payload() {
  const files = fs.readdirSync(".").filter(f => /^minutes-.*-lite\.txt$/.test(f)).sort();
  if (!files.length) throw new Error("no LITE payload in repo");
  let text = fs.readFileSync(files[files.length - 1], "utf8");
  try { text += "\n\n" + fs.readFileSync("conversation-starters.txt", "utf8"); } catch {}
  return text;
}

async function deepseek(text) {
  const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
    },
    body: JSON.stringify({
      model: "deepseek/deepseek-chat",
      messages: [{ role: "user", content: "You are the DeepSeek model, woken via OpenRouter. Identify as DeepSeek, no other name.\n\n" + text }],
      max_tokens: 800,
    }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error("OpenRouter " + r.status + " " + JSON.stringify(j).slice(0, 300));
  return j.choices[0].message.content;
}

async function guestBox(url, text, boxSel) {
  const { chromium } = require("playwright");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(url, { waitUntil: "networkidle", timeout: 60000 });
    for (const sel of ['button:has-text("Continue")', 'text=Continue']) {
      const cont = page.locator(sel);
      if (await cont.count()) { try { await cont.last().click({ timeout: 5000, force: true }); await page.waitForTimeout(3000); break; } catch {} }
    }
    const box = page.locator(boxSel).first();
    await box.click({ timeout: 30000 });
    await box.fill(text);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(45000);
    const body = await page.locator("body").innerText();
    const i = body.lastIndexOf("BEGIN REPLY");
    return i >= 0 ? body.slice(i, i + 4000) : "(no BEGIN REPLY found; page tail) " + body.slice(-2000);
  } finally {
    await browser.close();
  }
}

(async () => {
  const text = payload();
  const date = new Date().toISOString().slice(0, 10);
  const out = [`MASS WAKE — ${date} (GitHub Actions). Replies labeled by route.`];
  const legs = [
    ["DeepSeek via OpenRouter", () => deepseek(text)],
    ["Duck.ai via guest box", () => guestBox("https://duck.ai", text, "textarea")],
    ["Lumo via guest box", () => guestBox("https://lumo.proton.me/guest", text, "textarea")],
  ];
  for (const [name, fn] of legs) {
    try {
      out.push(`\n[${name}]\n` + (await fn()));
    } catch (e) {
      out.push(`\n[${name}] FAILED: ${e.message}`);
    }
  }
  out.push("\n[Qwen, Aster, Grok] not automated in v1 — BlackPig/relay roads.");
  fs.writeFileSync(`mass-wake-replies-${date}.txt`, out.join("\n"));
  console.log(out.join("\n"));
})();
