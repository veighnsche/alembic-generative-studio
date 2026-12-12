<p align="center">
  <img src="public/logo.webp" alt="Alembic Generative Studio logo" width="120">
</p>

<h1 align="center">Alembic Generative Studio</h1>

<p align="center">A bring-your-own-key, local-first studio for AI image generation.</p>

<p align="center">
  <a href="https://thatbio.vercel.app/tools/alembic/"><img src="https://img.shields.io/badge/Try_here-%E2%86%92-b8742a?style=for-the-badge" alt="Try here"></a>
  <a href="https://github.com/thatBiologyStudent/alembic-generative-studio-client"><img src="https://img.shields.io/badge/Windows_%26_Android_app-%E2%86%92-5b3fd1?style=for-the-badge" alt="Windows and Android app"></a>
</p>

Alembic is a web app where you chat with an LLM that writes prompts, generates images, **looks at the results** and iterates until they match what you asked for. Any image can be opened full size and reworked: inpaint, img2img, variations, remove the background, extract a reusable character prompt, describe, upscale.

You bring your own API keys (OpenAI, Claude, Gemini, OpenRouter, NanoGPT, Sogni, ArliAI, …) or point it at local servers (Ollama, AUTOMATIC1111 / Forge, SD.Next, ComfyUI). Everything is stored **in your browser** (IndexedDB): projects, chats, images and keys. There is no account and no database server.

Prefer an installed app? [Alembic Generative Studio Client](https://github.com/thatBiologyStudent/alembic-generative-studio-client) packages the same studio for **Windows and Android**, with projects saved straight to a folder on your device and no web proxy in between.

## Features

- **Chat-driven generation.** The assistant turns your request into prompts, picks size and aspect ratio from your wording ("a 3:4 portrait in 2k"), and can change project defaults ("from now on use 16:9").
- **Automatic quality check.** A vision model checks every generated image against your request and regenerates only the ones that don't match, within one retry budget per message. Broken renders (mush, noise) are retried with the same prompt. You can still **approve** a rejected image by hand.
- **Batches.** Send a list (one character or scene per line) and get one image per line, each checked on its own.
- **Steer it while it works.** Keep typing while the assistant runs: your message waits in a queue and joins the loop as soon as the model has finished thinking or the current image is done. A running batch pauses for it, then the assistant carries on with your change. Queued messages can be edited or removed, and **Stop** keeps them for later.
- **Long chats.** A meter above the chat shows how full the chat model's context is. At 75% (adjustable, or off) the older messages are summarised for the assistant, also in the middle of a run; the newest messages and your current request are kept word for word, and you still see the whole chat. The size comes from the provider, for Ollama and LM Studio from what is really loaded.
- **Characters and styles.** Reference mode redraws an attached character until a strict feature-by-feature comparison matches. Character and art-style presets are shared across projects and added to every new image. Pose references (experimental) come from 3D Openpose Editor scenes or OpenPose JSON.
- **Several providers at once.** Separate model slots for chat, generate, img2img, edit and upscale, each from any provider, with search and favourites. Requests run in parallel up to a limit you set per provider.
- **Image actions.** Mask-painting inpaint, img2img and variations, crop & resize, extract character or style, describe, upscale.
- **Animate.** Turn an image into a short looping **animated WebP**, for example a profile picture. A video model renders a silent clip with the image as first and last frame, and the browser converts it. Works with Sogni (included in its Unlimited plan), OpenRouter and NanoGPT video models, and a helper writes the motion prompt.
- **Sprite mode.** Generate on a solid background colour of your choice and get transparent PNGs. The background is removed by hand (sliders, eyedropper, live preview), with settings tuned once for a whole batch, or automatically, optionally checked by a vision model. The same Remove background tab works on any image. It uses the same keying as the standalone [Bios Background Remover](https://github.com/thatBiologyStudent/bios-background-remover).
- **The assistant asks before switching models.** If the current setup can't do something, it proposes a model and waits for your Allow / Decline.
- **Gallery.** Favourites, filters, and **Select** to delete many images at once. Deleting also removes the image's saved file from your output folder.
- **Saving, backup and sync.** Optional auto-save to a folder or downloads, project export/import, a full backup to one `.zip`, and direct device-to-device sync with a short code.
- **Runs anywhere.** Locally with one double-click, as a static site on Vercel with an optional built-in CORS proxy, as an installable web app (PWA), or as the [Windows and Android app](https://github.com/thatBiologyStudent/alembic-generative-studio-client). Works with mouse and touch.

## Screenshots

**Workspace:** chat on the left, gallery on the right. Here a four-line list became a batch of 3:4 portraits, each one passed the AI check (✓).

![Workspace with chat and gallery](docs/screenshots/workspace.png)

**Full view with actions:** paint a mask and describe the change (Edit / Inpaint), or turn a character into a reusable prompt (Extract character).

![Edit and inpaint panel](docs/screenshots/viewer-edit.png)

![Extract character panel](docs/screenshots/viewer-extract.png)

**Projects** are kept in the browser, with a cover image and image count.

![Project list](docs/screenshots/projects.png)

**Providers:** presets for cloud APIs, aggregators and local servers. Add as many as you like.

![Add provider dialog](docs/screenshots/add-provider.png)

**Settings:** image output to disk, backup and restore.

![Settings page](docs/screenshots/settings.png)

*The screenshots use the built-in offline demo provider, which draws placeholder images. Connect a real provider to get real images.*

## Prerequisites

- **[Node.js](https://nodejs.org/) 20 or newer**, with npm (included with Node.js). Only needed to run or build the app; visitors of a deployed site need nothing but a browser.
- **A modern browser:** Chrome, Edge, Brave, Opera, Firefox or Safari. "Save to a folder" needs Chrome, Edge or Opera (Brave after enabling a flag, see below); every other feature works in all of them.
- **At least one provider**, any of:
  - an API key for a cloud provider (OpenAI, Anthropic, Google Gemini, OpenRouter, NanoGPT, ArliAI, …), or
  - a local server: Ollama or LM Studio for chat, AUTOMATIC1111 / Forge, SD.Next or ComfyUI for images (started with its API enabled, e.g. `--api` for A1111).
- **For the assistant to see images** (AI check, extract character, describe): a chat model with vision, e.g. GPT-4o / GPT-4.1, Claude, Gemini, or a vision model in Ollama.
- **Optional:** a [Vercel](https://vercel.com/) account to host it.

Without any provider you can still try everything with the **Demo (offline)** provider that is set up on first start.

## Run locally

**Windows:** double-click **`start.bat`**. On the first run it installs dependencies, then it starts the app on http://localhost:5178 and opens your browser.

**Updates:** each time you start it, `start.bat` checks GitHub for a newer version and asks *Update now? [Y,N]* (it says yes on its own after 15 seconds). A cloned copy is updated with `git pull` (skipped if you changed files yourself); a downloaded zip copy gets the latest files from GitHub copied over it. Your projects, images and settings live in the browser, so updating never touches them. To skip the check, set the environment variable `NO_UPDATE_CHECK=1`. Copies from before this updater existed need one manual update first.

**Any OS:**

```bash
git clone https://github.com/thatBiologyStudent/alembic-generative-studio.git
cd alembic-generative-studio
npm install
npm run dev
```

Then open http://localhost:5178.

## Deploy (Vercel or any static host)

`npm run build` produces a static site in `dist/`. On Vercel, import the repo and choose the **Vite** preset. `vercel.json` already contains the SPA rewrite, and `api/proxy.ts` provides the optional CORS proxy as an Edge Function. On other static hosts everything works except the proxy.

## Sync between devices

Move projects, providers and settings from one browser to another with a short code, e.g. from the app on your PC (`start.bat`) to the website on your phone, or between two computers.

1. On the device that has the data: **Sync** (project list) → **Send from this device**. Choose what to send: all or chosen projects (with chats and images), providers (API keys only if you tick it), settings. Click **Create code**.
2. On the other device: **Sync** → **Receive on this device** and enter the code, or scan the QR code with a phone.
3. Both devices show the same 4-digit **check number**. If they match, click **Send now** on the sending device.

What happens on the receiving device: new projects are added; a project it already has is replaced only when the sent copy is newer; providers are added or updated (an existing key is kept when none is sent); settings are taken over (reload afterwards to apply them).

How it works: the two browsers connect directly with WebRTC and the data goes straight from one to the other, encrypted. A small relay (`/api/sync`) only passes on the connection handshake (a few KB) for up to 10 minutes; it never sees projects, images, settings or keys. Both devices must be open at the same time, and both need internet access or the same Wi-Fi. Some company, school or mobile networks block direct connections; then try another network or a phone hotspot.

**Setup for your own deployment:** the relay needs a small Redis database. In Vercel: your project → **Storage** (Marketplace) → **Upstash for Redis** → create (the free plan is plenty) → connect it to the project, then redeploy. That sets `KV_REST_API_URL` and `KV_REST_API_TOKEN` (`UPSTASH_REDIS_REST_URL` / `_TOKEN` also work). Without it, `/api/sync` answers "Sync is not set up on this server".

**Local copies (`start.bat`)** relay their handshakes through the public deployment (`https://thatbio.vercel.app/tools/alembic/api/sync`), so a local copy and the website can sync with each other. Set the environment variable `ALEMBIC_SYNC_SERVER` to change that: another deployment's `…/api/sync` URL, or `local` to keep codes on this machine only (then only browsers on this PC can use them).

## Install as an app (PWA)

The hosted version can be installed like an app: it then opens in its own window, starts instantly and opens offline.

- **Chrome, Edge, Brave (desktop and Android):** click **Install app** on the project list, or the install icon in the address bar.
- **Safari on iPhone/iPad:** Share → **Add to Home Screen**. On macOS Safari: File → **Add to Dock**.

Notes:
- Generating still needs your providers to be reachable; local servers (A1111, SD.Next, ComfyUI, Ollama) work without internet.
- Only the app's own files are cached. Requests to providers and to `/api/proxy` always go to the network.
- When a new version is deployed, a **"A new version is available · Reload"** notice appears. Nothing reloads on its own, so a running generation is never cut off.
- Chrome and Edge share your data between the installed app and the website (same address). On iPhone/iPad the home-screen app has its own storage, so move projects over with Backup & restore. Home-screen apps are also exempt from Safari's 7-day data cleanup.
- Installing needs https (or localhost), so it works on Vercel and with `npm run build` + `npm run preview`. `start.bat` runs the dev server, where the service worker is switched off.

## Providers

Add as many providers as you like under **Providers** (the gear icon). Each one has a preset that fills in the base URL, protocol and image settings, and you can change any of them. One provider can serve chat, images, or both with a single key.

| Group | Presets |
|---|---|
| Free | Cloudflare Workers AI (chat + images, see [below](#free-providers)), NVIDIA NIM (chat + images), CivitAI (images, free tier + Buzz), Bing Image Creator (via the [Bing Image Sidecar extension](https://github.com/thatBiologyStudent/bing-image-sidecar-orchestrator)) |
| Cloud | OpenAI (chat + images), Anthropic, Google Gemini (chat + Gemini image / Imagen), xAI (chat + images), Mistral, DeepSeek, Groq, Together, DeepInfra (chat + images) |
| Aggregators & subscriptions | OpenRouter (chat + images + video), NanoGPT (chat + images + video), Sogni AI (chat + images + video, see [below](#sogni-ai)), OpenArt (images, sign in with your account, see [below](#openart)), LiteRouter (chat + images), Featherless, ArliAI, OpenCode Go, Command Code, Chutes, Requesty |
| Local | Ollama, LM Studio, AUTOMATIC1111 / Forge, SD.Next, ComfyUI |
| Other | Custom OpenAI-compatible, Google Flow (via the [Flow Sidecar extension](https://github.com/thatBiologyStudent/flow-sidecar-orchestrator), see [below](#google-flow-flow-sidecar-extension)), Demo (offline) |

**Picking models.** Each project has five model slots, and every slot lists the models of all your providers, with search, favourites (star) and "Add model by name…":

| Slot | Where | Used for | When empty |
|---|---|---|---|
| Chat | under the chat box | the assistant | — |
| Generate | under the chat box | text-to-image | — |
| Edit | viewer → Edit / img2img tab | img2img, inpaint, variations, the assistant's `edit_image` | uses the Generate model |
| Img2img | under the chat box (Txt2img / Img2img / Edit switch) | whole-image img2img and reference images | uses the Edit model, then the Generate model |
| Upscale | viewer → Upscale tab | upscaling, the assistant's `upscale_image` | uses the Generate backend's built-in upscaler (A1111, SD.Next, ComfyUI, ArliAI) |

The slots can use different providers. For example, chat on Claude, generate with FLUX on OpenRouter, edit with a NanoGPT edit model, and upscale with NanoGPT's Topaz. When a provider reports model capabilities, which NanoGPT and OpenRouter do, each slot shows only matching models. Tick **all** to see everything.

**Size settings.** Pick an aspect ratio and a resolution tier, **1k / 2k / 3k / 4k** (≈ 1, 4, 9 and 16 megapixels), in the generation settings. The exact pixel size is calculated for you and shown next to the buttons.

**Sizes from chat.** The assistant can set the size for one request. "Make a 3:4 portrait in 2k" passes `aspect_ratio: "3:4"` and `resolution: "2k"`. 1k ≈ 1 MP, 2k ≈ 4 MP, 3k ≈ 9 MP, 4k ≈ 16 MP, and the ratio is kept exact (3:4 at 1k = 864×1152). "From now on use 16:9" calls `update_settings`, which changes the project defaults. The size each backend receives:
- **A1111, SD.Next, ComfyUI:** exact pixels.
- **OpenAI:** its fixed sizes.
- **Gemini and OpenRouter:** an aspect ratio plus a 1K/2K/4K tier.
- **NanoGPT:** the closest size the chosen model declares (`WxH`, `W*H`, `1k`/`2k` tiers, or named presets).

The tool result tells the assistant which size was actually produced.

**Automatic check and retries** (generation settings → "AI checks every generated image"; off by default). After each generation, the chat model looks at every image and judges it against your request. Images that don't match are regenerated, only the failed ones, using the checker's improved prompt. This repeats until they pass or the **max retries** limit is reached. You can set the limit from 0 to 5, and 0 means check only. Each check is one vision call and each retry is a new generation, so keep the limit low on pay-as-you-go plans. Gallery tiles show ✓ for images that passed and "✗ failed check" for ones that didn't, with the reason on hover and in the Info tab. The check needs a chat model with vision. Without one, it is skipped and the images pass.

**Batches.** In chat, give a list (one character or scene per line, or "make one image for each of …"). The assistant uses `generate_batch` and produces each item one after another, each checked on its own. Progress shows in the chat as items finish. In **Direct** mode, tick **Batch**: every line of your message becomes its own prompt. Bullet and number prefixes are stripped.

**Several images from one prompt.** The "Images" setting, or `count` in chat, is sent in as few requests as each provider allows:
- **A1111 / SD.Next:** up to 8 per request (`batch_size`).
- **ArliAI:** up to 4 per request. If ArliAI refuses a batch, for example because it's over your megapixel allowance, it falls back to one image per request.
- **NanoGPT:** up to each model's declared `max_images`.
- **OpenAI:** up to 10 per request (dall-e-3: 1).
- **OpenRouter:** `n`, topped up with extra requests if the model returns fewer.
- **Imagen:** up to 4 per request.
- **Gemini image models:** one per request.

**Model-specific settings (NanoGPT).** Seed, negative prompt, steps, CFG and strength are only sent to models whose catalogue entry lists them. Most NanoGPT models list none, and models like Chroma reject unknown settings. If no Edit model is set and the Generate model can only work from text, editing is disabled with a hint instead of sending the image to a model that can't use it.

**The assistant can propose a model, and you approve it.** When the current setup can't do something, e.g. editing while your Generate model is text-only, or no upscaler is set, or when you ask for a different or cheaper model, the assistant takes two steps. First it calls `list_models`: edit/generate/upscale-capable models from all your providers, favourites first, with NanoGPT prices. Then `request_model_change`. An **Allow / Decline** card appears in the chat and the assistant waits. Only **Allow** switches the model, so it never changes models on its own. After approval it continues with your request.

**ArliAI** uses separate API keys for text and images. Its preset has two key fields and uses the SD.Next API. Any other provider can also take a separate image key (\"Image API key (only if different)\").

**NanoGPT upscalers** (Topaz, Clarity, SeedVR2, VOSR2, P-Image, Upscaler) get the size control each model declares: `upscale_factor` for Topaz, a factor such as `"2"` for Pruna, or a `2k`/`4k`/`8k` target for SeedVR2/VOSR2.

**How image models are found:**
- OpenAI keeps only `gpt-image` / `dall-e` models from `/models`
- OpenRouter uses `/images/models`, which lists every image model it has (FLUX, Seedream, GPT image, Gemini image, …)
- NanoGPT uses its own `/image-models` catalogue
- LiteRouter, DeepInfra and other mixed lists are filtered by their metadata (`output_modalities`, `modality`, `type`), with a fallback to known image-model names (flux, sdxl, imagen, …)
- Gemini keeps the `*-image` and `imagen-*` models from the native models list
- A1111, SD.Next and ComfyUI list their installed checkpoints

| Image protocol | txt2img | img2img | inpaint | upscale | interrogate |
|---|---|---|---|---|---|
| OpenAI Images API (OpenAI, NanoGPT, LiteRouter, xAI, DeepInfra, …) | ✓ | ✓ | ✓ (mask) | – | – |
| OpenRouter (`/images`, falls back to image output from chat) | ✓ | ✓ | ✓* | – | – |
| Google Gemini / Imagen | ✓ | ✓ (Gemini image models) | ✓* | – | – |
| AUTOMATIC1111 / Forge, SD.Next | ✓ | ✓ | ✓ | ✓ | ✓ |
| ComfyUI | ✓ | ✓ | ✓ | ✓ | – |
| Google Flow (Flow Sidecar extension) | ✓ | ✓ (reference image) | – | – | – |
| Bing Image Creator (Bing Image Sidecar extension) | ✓ | ✓ (reference image) | – | – | – |
| Cloudflare Workers AI | ✓ | ✓ (FLUX.2, Stable Diffusion models) | – | – | – |
| NVIDIA NIM (build.nvidia.com) | ✓ | ✓ (FLUX.1 Kontext and other edit models) | – | – | – |
| CivitAI (SD 1.5, SDXL/Pony/Illustrious, Flux.1 checkpoints) | ✓ | ✓ | – | – | – |
| Sogni AI (creative workflows) | ✓ | ✓ (reference image) | – | – | – |

\* These providers have no real mask input, so the mask is sent as a second image with an instruction to change only the white area. How closely the model follows it depends on the model.

### Google Flow (Flow Sidecar extension)

Alembic can generate and edit images in **Google Flow** through the [Flow Sidecar Orchestrator](https://github.com/thatBiologyStudent/flow-sidecar-orchestrator) browser extension. Generations run in your open Flow project and use your **Flow credits**.

1. Install Flow Sidecar **1.2.3 or newer** (Chrome/Edge → Extensions → Developer mode → Load unpacked → the `flow-sidecar-extension` folder).
2. Open [Google Flow](https://flow.google.com), sign in and open a project. Best: drag that tab into its **own window** and leave it visible, so the browser doesn't slow it down.
3. In the Flow Sidecar side panel, tick **"Allow Alembic to control Flow"** (off by default).
4. In Alembic → Providers → Add provider → **Google Flow (Flow Sidecar extension)** → Save. The status line in the dialog should show ✓ Connected.
5. Pick one of its models (Nano Banana 2.1, Nano Banana Pro, Nano Banana 2 Lite) as the Generate and/or Edit model and chat as usual. A dot next to the model shows whether Flow is ready (green), needs a step (amber) or can't be reached (red); hover it for the fix.

What it supports: text-to-image and edits (the source image is sent to Flow as a reference; no masks), aspect ratios 16:9, 4:3, 1:1, 3:4 and 9:16 (others map to the nearest), up to 4 images per request (more are split into several requests), output about 1K. A generation takes roughly 20–120 seconds and only one runs at a time; if Flow is busy, Alembic waits and retries.

The extension only connects on `http://localhost:5178`, `http://127.0.0.1:5178` and `https://thatbio.vercel.app`. For another address, add it to `content_scripts[1].matches` in the extension's `manifest.json` and reload the extension. If the extension is updated or reloaded, refresh the Alembic page.

### Sogni AI

**Sogni AI** (chat, images and video) uses your Sogni API key. Image and video jobs run as Sogni creative workflows through the proxy, and models covered by the **Unlimited** plan are marked in the model picker. Chat uses Sogni's OpenAI-compatible text models with Sogni's own media tools turned off, so Alembic stays in charge of generating.

- The **Sensitive Content Filter** is a setting on the provider and is sent with every request. Sogni's website setting does not apply to the API.
- Sizes keep the short edge at 512 px or more and are scaled to the requested size afterwards.
- When Sogni pauses a job (daily trial limit, a one-time consent, credits), Alembic shows Sogni's own reason.
- For **Animate**, LTX 2.5, LTX 2.3, WAN 2.2 and MiniMax H3 are available. MiniMax H3 only renders 16:9 or 9:16, so other image shapes are padded for the upload and cropped back out of the video.

### Animate (animated WebP)

Open an image, then **Animate**. Pick a provider with video models (Sogni, OpenRouter or NanoGPT), a model, the length, frame rate, size and quality, then click **Animate**. The video model gets the image as first frame, and as last frame too when it supports that, so the clip loops seamlessly. Other models play forward and then backward. The video is silent and requested at the lowest resolution on offer, then converted in the browser into a looping animated WebP that is saved as a new image.

- The tab shows the image size, the video size the chosen model will produce, and the final WebP size. Models that would crop your image are marked, and the default is the cheapest model that keeps the image's shape.
- **Write motion prompt** asks the chat model to look at the image and write a motion prompt (or expand your idea into one) that fits a loop of that length.

### OpenArt

**OpenArt** (images) connects through OpenArt's MCP server (`https://mcp.openart.ai/mcp`) and uses your OpenArt credits. There is no API key: save the provider, then click **Sign in with OpenArt** and log in in the window that opens. Alembic registers itself with OpenArt automatically (OAuth with PKCE) and refreshes the sign-in on its own.

- It needs **Route through proxy** (on by default), so it works with `start.bat` locally and on a Vercel deployment, not from a static host. OpenArt does not accept requests straight from a browser.
- The sign-in is kept only in that browser. It is never put in backups or sent by device sync, so sign in once on each device. **Sign out** revokes it.
- OpenArt does not document its MCP tools, so Alembic picks the generate, edit, upscale, model-list and status tools by name and fills them from their input schemas. **Show available tools** in the provider dialog lists what your account exposes; **Copy as JSON** copies it for bug reports.
- OpenArt runs other companies' models, and each vendor applies its own moderation. A `VENDOR_REJECTED` error means that vendor refused the prompt. Rephrase it without franchise or character names, or pick another model.

### Free providers

The **Free** group in "Add provider" lists services you can use without paying. Their model lists are read from the provider (and refreshed daily, or with the refresh button in the model picker), so new models show up on their own:

- **Cloudflare Workers AI** (chat + images). The free plan gives 10,000 "neurons" per day, shared by chat and images. FLUX.1 schnell is cheap (well over 100 images a day); Leonardo and FLUX.2 dev use much more. You need your **Account ID** and an **API token** with the "Workers AI" permission ([create one](https://dash.cloudflare.com/profile/api-tokens)). FLUX.1 schnell and the Leonardo models only create from text; pick a FLUX.2 or Stable Diffusion model as the Edit model. For chat, use a model with tool calling and vision, e.g. Llama 4 Scout. The proxy is on by default because Cloudflare's API blocks direct browser requests.
- **NVIDIA NIM** (chat + images, [build.nvidia.com](https://build.nvidia.com)). Free with an NVIDIA Developer account under NVIDIA's trial terms, at about 40 requests per minute across all models. Create a key at [build.nvidia.com → API Keys](https://build.nvidia.com/settings/api-keys). Chat models come from NVIDIA's `/v1/models` list, image models live from NVIDIA's API catalog, so new models appear without an Alembic update. FLUX.1 sizes are fixed, so the closest aspect ratio is used. For edits, set FLUX.1 Kontext (or another edit model) as the Edit model; the source is sent as a small JPEG because NVIDIA only accepts small inline images. The proxy is on by default.
- **CivitAI** (images, freemium). Add your API key from civitai.com → Account settings. Models on CivitAI's free tier cost no Buzz (daily quota, queued after paid work), and the provider setting "Use CivitAI's free tier" uses it automatically. Any other model is paid with Buzz from your account. Any SD 1.5, SDXL-based (Pony, Illustrious, NoobAI) or Flux.1 **checkpoint** works: in the model picker choose "Add model by name" and paste the model's **AIR** from its CivitAI page (details box), e.g. `urn:air:sdxl:checkpoint:civitai:101055@128078`.
- **Bing Image Creator** (images, free) through the [Bing Image Sidecar Orchestrator](https://github.com/thatBiologyStudent/bing-image-sidecar-orchestrator) extension. Install the extension, open [Bing Image Creator](https://www.bing.com/images/create/ai-image-generator) in a tab (sign in to Microsoft, otherwise Bing adds a watermark), tick **"Allow Alembic to control Bing"** in the extension's side panel, then add the provider. Aspect ratios 1:1, 3:2 and 2:3, about 1K output, edits with one reference image (no masks). Like Flow Sidecar, it only connects on `localhost:5178`, `127.0.0.1:5178` and `thatbio.vercel.app`.

### Proxy (CORS workaround)

Many providers don't accept requests made directly from a web page. For those, turn on **Route through proxy** in the provider's settings. Requests then go through this app's own small pass-through server, which forwards them and stores nothing:

- **Running locally (`start.bat`):** the local Vite server handles `/api/proxy`. It can also reach local servers, so with the proxy on, Ollama, A1111 and ComfyUI work **without** any CORS flags (ComfyUI's progress WebSocket is relayed too).
- **On Vercel:** `api/proxy.ts` is an Edge Function that does the same, but it refuses private/local addresses.

Your API key passes through the proxy server you run, either your machine or your own Vercel deployment. New providers that aren't known to allow browser requests start with the proxy turned on.

### CORS flags (only needed without the proxy)

Browsers block cross-origin requests unless the server allows them. Replace the origin below with your own (`http://localhost:5178` locally, or your Vercel URL):

- **Ollama:** set the environment variable `OLLAMA_ORIGINS=http://localhost:5178`, then restart Ollama
- **A1111 / Forge:** `--api --cors-allow-origins=http://localhost:5178`
- **SD.Next:** `--cors-origins=http://localhost:5178`
- **ComfyUI:** `--enable-cors-header http://localhost:5178`

When the app is hosted on https (Vercel), you can still reach `http://localhost` servers. Chrome may ask for permission to access the local network. LAN addresses like `http://192.168.x.x` are blocked as mixed content, so use localhost or put the server behind https.

### ComfyUI workflows

ComfyUI ships with built-in workflows (checkpoint → KSampler) for txt2img, img2img, inpaint and upscale. You can replace any of them in the connection's advanced settings with your own **API-format** workflow (export it with "Save (API format)"). Put placeholders in string values, for example `"seed": "{{seed}}"`. The available placeholders are `prompt negative seed width height steps cfg sampler scheduler model count denoise image mask scale`. If your workflow has the model name written into it, pick **(model set in workflow)** in the model list.

## How it works

- `src/providers/llm/*` contains thin `fetch` adapters with streaming, vision and tool calling
- `src/providers/image/*` contains one adapter per image backend behind a shared `ImageBackend` interface, with capability flags that turn UI actions on or off
- `src/agent/runAgent.ts` runs the tool loop. The LLM can call `generate_image`, `edit_image`, `upscale_image` and `view_image`, and the generated images are sent back to it so it can see them
- `src/db/*` holds the Dexie (IndexedDB) schema, plus project export and import as `.zip`

## Where data lives, backups and image output

Everything (projects, chats, images, providers, keys) is stored in the browser's IndexedDB for this site's address only. The hosted version counts anonymous page views with Vercel Web Analytics (no cookies, nothing from your projects or keys); local copies don't. It survives closing the browser, but **not** these:
- another browser, device or profile
- private windows
- clearing site data
- a different URL (`localhost` and the deployed site are separate, and so are Vercel preview URLs)

Safari also deletes site data after 7 days without a visit. When you create a project or save a provider, the app asks the browser to protect its storage from being cleared when disk space runs low. Settings shows whether that was granted.

**Backup & restore** (Settings): **Backup everything** saves all projects (chats + images), providers and settings in one `.zip`. API keys are left out unless you tick "Include API keys". **Restore** merges a backup into the current browser: existing projects are skipped, and providers are added or updated. Single projects can still be exported from the project menu and imported on the project list, and that Import button also accepts full backups.

**Deleting** images (one at a time, or several with **Select** in the gallery) or a whole project also deletes their saved files, when they were saved to a folder and Alembic still has access to it. Downloads can't be taken back.

**Image output** (Settings) saves every generated image to disk automatically:
- **Save to a folder:** Chrome, Edge and Opera. Brave has it switched off by default: enable it at `brave://flags/#file-system-access-api`, then relaunch. Pick any folder, and images go into one subfolder per project. After a browser restart, the browser asks once to allow access again: a small "Allow" bar appears, and images generated meanwhile wait and are written after you click it.
- **Auto-download:** every browser, including Firefox and Safari. Each image is downloaded to the browser's download location, so point that at your output folder. Browsers can't create subfolders for downloads, so files are prefixed with the project name instead.

Options:
- only save images that passed the AI check
- write a `.json` with prompt/settings next to each image
- include uploads

File names look like `2026-11-17_151237_txt2img_a-blue-owl_jvihcqe2.png`.

## License

Copyright © 2026 thatBiologyStudent. Licensed under the [GNU Affero General Public License v3.0](https://www.gnu.org/licenses/agpl-3.0.html) (AGPL-3.0). The full text is in [LICENSE](LICENSE).

You may use, change and share this project, also commercially. If you distribute it or a modified version (for example as a download or a desktop app), or run a modified version as a website or online service, you must release your full source code under the same license and keep the copyright notices.
