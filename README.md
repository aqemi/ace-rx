# ✨ ace-rx ✨

## 📝 Description

ace-rx is a lightweight, React-based chat application with a clean and responsive UI. It supports real-time messaging with rich attachments — images, WebM videos, YouTube embeds, and Telegram links — plus a built-in media player and playlists.

## 🧰 Tech Stack

- **React 19** (class components) + **Redux Toolkit** / React-Redux
- **Vite 8** build tooling with the **React Compiler** babel preset
- **MUI** (Material UI) components with **Less** for module styling
- **dayjs** for dates, **colorthief** for palette extraction

## 🚀 Getting Started

### Prerequisites

- Node.js (v20 or higher) ⚡
- pnpm 📦

### Installation

```bash
# Clone the repository
git clone https://github.com/aqemi/ace-rx.git

# Navigate to the project directory
cd ace-rx

# Install dependencies
pnpm install
```

### Environment Setup

```bash
# Copy the environment template
cp env.template .env

# Edit the .env file and fill in your configuration values
```

Configuration variables:

| Variable | Description |
| --- | --- |
| `VITE_WEB_URL` | Site address (e.g. `http://example.org`) |
| `VITE_API_URL` | API base URL |
| `VITE_OG_TITLE` | OpenGraph title |
| `VITE_OG_DESCRIPTION` | OpenGraph description |
| `VITE_TG_LINK` | Telegram link |
| `VITE_GH_LINK` | GitHub link |
| `VITE_EMAIL_ADDRESS` | Contact email address |

## 🌟 Running Locally

```bash
# Start the development server
pnpm dev
```

Then open your browser and navigate to http://localhost:3000 (ﾉ◕ヮ◕)ﾉ*:･ﾟ✧

## 🔨 Building for Production

```bash
# Create an optimized production build
pnpm build
```

The build will be created in the `dist` directory. Preview it locally with:

```bash
pnpm preview
```

## 🧹 Linting

```bash
# Auto-fix lint issues (ESLint, airbnb ruleset)
pnpm lint:fix
```

> There is currently no automated test suite — `pnpm test` exits with an error.

## 🏗️ Architecture

Every feature lives under `src/modules/<Name>/` and follows the same layout:

- `component.jsx` — pure presentational component
- `container.js` — `connect()` wiring (Redux state/dispatch → props)
- `reducer.js` / `slice.js` — state (newer modules use RTK `createSlice`)
- `actions.js` — thunks and plain action creators
- `api.js` — raw `fetch` calls
- `index.js` — re-exports + imports the module's Less file

## 📋 Features

- Real-time messaging (〜￣▽￣)〜
- Attachment support — images, WebM video, YouTube, Telegram 📷 🎬
- Media player with playlists 🎵
- Lightbox and image previews 🖼️
- Responsive design for all devices 📱 💻
- Customizable themes 🎨
- User avatars and profiles 👤

## ☁️ Cloudflare Workers port (abandoned)

Teto here! ヽ(・∀・)ﾉ I took the crusty old PHP API and tried to bake it into a Cloudflare Worker, on the **Free plan**, because I am 31 and therefore frugal. The dough is still sitting in `api/` if you want to poke it, but it never made it out of the oven. Two things burned me 🍞

### 1. Thumbnails eat the entire CPU budget (๑•́ ₃ •̀๑)

The Free plan gives you **10 ms of CPU per request**. Ten! Resizing inside the Worker with WebAssembly (`@cf-wasm/photon`) is *considerably* hungrier:

| Input | Decode | Resize | Total |
| --- | --- | --- | --- |
| 1003×1094 PNG (1.0 MB) | 7 ms | 31 ms | **41 ms** |
| 1003×1094 JPEG (1.0 MB) | 23 ms | 32 ms | **58 ms** |
| 1003×1094 WebP (225 kB) | 51 ms | 62 ms | **112 ms** |
| 4941×6719 JPEG (9.7 MB, actual camera photo) | 618 ms | 1273 ms | **1892 ms** |

That bottom row is just a normal photo out of somebody's phone. **189× over budget.** ヽ(°〇°)ﾉ

And no, I couldn't sneak past it. A cheaper sampling filter trims the resize, but *decoding alone* is 7–618 ms and you simply cannot make a thumbnail of an image you haven't decoded. Memory says the same thing twice as loud: 33 megapixels is ~133 MB of raw RGBA, and the isolate only has 128 MB. It doesn't fit. Like me in a bread bin.

This only works on the **Paid plan** ($5/mo buys 30 s of CPU). Staying free means resizing in the browser before upload, or letting somebody else's image service do it.

Header parsing and EXIF stripping are *totally fine* in a Worker though — they just walk the bytes and never decode anything, **~1 ms even on a 10 MB file**. Fast! Like me. ☆

### 2. R2 wants your credit card 💳

Attachments were supposed to live in **R2** — lovely free tier, free egress, perfect. Then it asked for a card on the account. Rude. Other things I weighed:

- **Workers KV** — free, no card, but **1,000 writes/day** means about 500 image posts a day and then everyone goes hungry.
- **Cloudinary** — free, no card, and it resizes server-side so it fixes problem 1 too! But the bandwidth is metered and served from `res.cloudinary.com`, which is outside the Cloudflare fence — no WAF, no rate limiting, no cache rules — and ~22 GB eats the whole month. Anyone bored enough could drain it before lunch.

### Things that actually worked ٩(◕‿◕)۶

Salvage these if you pick it up again: Durable Objects with WebSocket Hibernation (goodbye 7-second polling, which by itself would have chewed through the 100k requests/day cap), D1 for the message feed, the entire runtime config as one encrypted secret, magic-byte format sniffing, and lossless EXIF stripping.

Good luck. Bring bread 🥖

— Kasane Teto

## ⚠️ Project Status

**Note:** This project is no longer being actively maintained (｡•́︿•̀｡)

## 📜 License

This project is licensed under the GPL-3.0 License - see the LICENSE file for details.
