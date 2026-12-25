# restricted.lucafchala.com

> A self‑contained capture‑the‑flag puzzle: a static page hides a gate, the gate hides an access code, and the code earns a spot on a public leaderboard backed by a tiny Cloudflare Worker.

**Live:** [restricted.lucafchala.com](https://restricted.lucafchala.com) · **Worker:** `ctf-leaderboard.lucafchala.workers.dev` · **Stack:** static HTML + Cloudflare Worker (TypeScript) + Workers KV

Part of the [lucafchala.com ecosystem](https://github.com/lucafchala/lucafchala.com#the-ecosystem) (it does **not** use the shared design system — see [Design](#design)).

> **Spoiler‑free by design.** This README documents *how the project is built and deployed*, not how to solve it. The passphrase, the valid access code, and the derivation details are intentionally **omitted** so the puzzle stays solvable. Everything a solver needs is already on the page — "no guessing, no brute force."

---

## What it is

**One sentence:** `restricted` is a browser CTF where you get past a client‑side gate, work out a fixed 6‑character access code, and submit it with a username to a Cloudflare Worker that validates it server‑side and appends you to a shared leaderboard stored in KV.

**In a paragraph:** The whole challenge ships as one static `index.html` — the gate, the post‑gate "vault", and the leaderboard UI are all there, with the logic and clues deliberately obfuscated in the client. Getting the passphrase only reveals the next stage; the actual win condition is submitting the one correct access code. Submission goes to a small TypeScript Worker (`src/index.ts`) that holds the canonical answer and the leaderboard. The leaderboard is readable by anyone — including people who haven't solved it — which is part of the game.

---

## Architecture

```
            restricted.lucafchala.com (static index.html)
            │   gate → vault → leaderboard form         (all client-side, obfuscated)
            │
            │   GET  ?action=list   ─────────────►  ┌─────────────────────────────────────┐
            └─  POST {username, code} ───────────►  │  Worker: ctf-leaderboard            │
                                                    │  src/index.ts                       │
                                                    │   • validates code server-side      │
                                                    │   • appends entry to leaderboard     │
                                                    │   • CORS: Access-Control-Allow-Origin: *
                                                    │   • KV binding "KV" → key "entries"  │
                                                    └─────────────────────────────────────┘
```

- **Front end:** static `index.html`, served at `restricted.lucafchala.com`. Implements the gate (a hardcoded attempt limit with a cooldown, tracked in `localStorage`) and the vault submission UI. Two off-screen decoy links are only a red herring for the curious; nothing records who follows them.
- **Back end:** a single Cloudflare Worker (`src/index.ts`):
  - `GET …?action=list` → returns the leaderboard as JSON.
  - `POST` with `{ username, code, social? }` → validates `code` against the canonical value and, if correct, appends the entry. The timestamp is always the server's clock (a client `ts` is ignored), and `social` becomes a link only if it is a plain `https://` URL (no user/password, at most 96 chars); anything else is kept as text with `"<>` and control characters stripped.
  - CORS is open (`*`) so the static page can call it cross‑origin.
- **Storage:** a Workers **KV** namespace (binding `KV`), leaderboard under the key `entries`.
- **`_headers`** (Cloudflare Pages) sets the CSP and blocks framing. The inline script is allowed by its hash, not by `'unsafe-inline'`: after editing the script, run `node --test tests/*.test.mjs`, which prints the new hash, and put it in `_headers`, or the page opens with a dead script. This also keeps out the bot-detection script Cloudflare adds to pages, and the 1-year cookie it used to set. If the Worker's address changes, change it in `connect-src` too, or the leaderboard stops loading.
- **`robots.txt`** allows everything: there is nothing to hide on the static site.

> **Where the answers live (for maintainers, not solvers):** the gate passphrase and clue logic are obfuscated inside `index.html`; the authoritative access code is computed by the Worker with the same v2 formula the page uses (`PFX`/`TGT`/`codigoV2` in `src/index.ts` mirror `_PFX`/`_tgt`/`_code` in `index.html` — keep both copies identical). There is no hard-coded code anymore; the old constant was retired. An optional Worker secret `CTF_CODE` overrides the computed value.

---

## Prerequisites

- **Node.js** and **[Wrangler](https://developers.cloudflare.com/workers/wrangler/)** v4 (`npx wrangler`).
- A **Cloudflare** account with a **KV namespace** bound as `KV` (the id is committed in `wrangler.jsonc`; replace it with your own namespace id if you fork).
- For CI deploys: a `CLOUDFLARE_API_TOKEN` GitHub Actions secret.

## Configuration

`wrangler.jsonc`:

```jsonc
{
  "$schema": "node_modules/wrangler/config-schema.json",
  "name": "ctf-leaderboard",
  "main": "src/index.ts",
  "compatibility_date": "2025-02-04",
  "observability": { "enabled": true },
  "kv_namespaces": [
    { "binding": "KV", "id": "c240dc4587cd4ee890a20761aae811e5" }
  ]
}
```

| Name | Type | Description |
|---|---|---|
| `KV` | KV binding | Stores the leaderboard (`entries` key) |
| `CLOUDFLARE_API_TOKEN` | GitHub Actions secret | Used by the deploy workflow to publish the Worker |

No other secrets are required: the access code is computed from the same formula as the page (an optional `CTF_CODE` Worker secret overrides it).

## Install & deploy

```bash
git clone https://github.com/lucafchala/restricted.git
cd restricted

# run the Worker locally
npx wrangler dev          # serves src/index.ts; open index.html separately for the front end

# deploy the Worker
npx wrangler deploy
```

**CI:** `.github/workflows/deploy-worker.yml` deploys the Worker on every push to `main` (and on manual `workflow_dispatch`) using `cloudflare/wrangler-action@v4` with `wranglerVersion: '4'` and the `CLOUDFLARE_API_TOKEN` secret. The static `index.html` is served from `restricted.lucafchala.com` (its own Pages/hosting setup).

---

## Leaderboard API

```
GET  https://ctf-leaderboard.lucafchala.workers.dev/?action=list
     → 200 [ { username, … } ]

POST https://ctf-leaderboard.lucafchala.workers.dev/
     body: { "username": "...", "code": "..." }
     → 200 on a correct code (entry appended)   /   rejected otherwise
```

Responses include permissive CORS headers so the puzzle page can call the Worker directly from the browser.

The page treats every entry as untrusted: `_esc()` escapes `& < > " '`, and a `social` value is rendered as a link only when it starts with `https://`. The Worker sanitises too, so either side alone keeps the leaderboard safe.

---

## File structure

```
.
├── index.html                       # The full CTF: gate + vault + leaderboard UI (obfuscated client logic)
├── src/
│   └── index.ts                     # Cloudflare Worker: GET leaderboard, POST validated submission, KV "entries"
├── wrangler.jsonc                   # Worker config (name "ctf-leaderboard", KV binding, compat date)
├── robots.txt                       # Allows everything
└── .github/workflows/
    └── deploy-worker.yml            # Deploy Worker on push to main / manual dispatch (wrangler-action v4)
```

---

## Design

Intentionally **off‑brand** — this puzzle uses a vintage, printed‑document look rather than the [shared ecosystem design system](https://github.com/lucafchala/lucafchala.com#design-system):

- **Fonts:** *IM Fell English* (serif) + *Courier Prime* (monospace), served from `fonts/` (OFL), so a visit makes no request to Google.
- **Palette:** warm paper — `--bg #f5f0e1`, `--paper #ede8d5`, `--ink #1a1612`, `--rule #c8b89a`, with `--red #8b1a1a` / `--green #1a4a1a` / `--link #00008b` for state.

The mismatch is deliberate: `restricted` is a standalone game, not a network page, so it doesn't inherit the amber‑on‑black identity.

---

## Status

**In production** as a live puzzle. The leaderboard is public and persists in KV.

## Aviso de lançamento de álbum (fotos)

O `index.html` carrega `https://fotos.lucafchala.com/destaque.js` (com `async fetchpriority="high"`, antes do `</body>`). O script já vem com os dados do álbum, não faz outro pedido e **só desenha algo quando o fotos lança um álbum com "Destaque máximo no site"** marcado: uma faixa azul no topo, "TURMA 2026 · COLÉGIO SANTA CRUZ **Entre Nós** · o álbum está no ar · Ver o álbum →". Em 21/12/2026 o destaque está ligado, com o Entre Nós; quando for desligado no painel do fotos, nada aparece.

- A faixa vive num shadow root fechado, então o CSS desta página não a afeta e ela não afeta a página. É montada sem `innerHTML` e sem cookie.
- O × esconde a faixa por 3 dias naquele aparelho (`localStorage`).
- Se o fotos estiver fora do ar, nada aparece e a página segue normal.
- **O `fetchpriority="high"` é o mesmo dos outros sites, mas aqui não evita o empurrão:** esta página aparece sem esperar por nenhum script, então a faixa entra logo depois do primeiro desenho e empurra o resto 44 px para baixo. Medido em 24/12/2026 num celular lento simulado: uns 20 ms depois, CLS 0,03 (o limite do Google é 0,1), igual com e sem o atributo. No lucafchala.com, no url e no paste, que esperam os próprios scripts, ela já sai no primeiro desenho.
- A CSP do site (`_headers`) libera `https://fotos.lucafchala.com` em `script-src` por causa deste aviso.
- **Não faz parte do desafio:** o script é público, vem de outro site e não guarda pista nenhuma. Quem resolve o CTF pode ignorá-lo.
- Para tirar: apague a linha do script.
- O quadro de todos os sites (quais usam este script e quais usam a versão posta pelo servidor) está no `docs/ALBUM.md` do fotos, "Aviso nos outros sites".
