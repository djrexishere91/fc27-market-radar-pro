<p align="center">
  <img src="assets/logo.png" alt="FC 27 Market Radar Pro Logo" width="140" />
</p>

<h1 align="center">FC 27 Market Radar Pro</h1>

<p align="center">
  <b>Real-time EA Sports FC 27 Ultimate Team Web App Market Radar for PC, PS5 & Xbox</b><br/>
  Zero-false-positive live lowest BIN verification • Auction & 59th-min snipe alerts • Fodder Index • 5 Languages
</p>

<p align="center">
  <img src="https://img.shields.io/static/v1?label=Platform&message=PC%20%7C%20PS5%20%7C%20Xbox&color=00f5a0&style=flat-square" alt="Platform" />
  <img src="https://img.shields.io/static/v1?label=Browsers&message=Chrome%20%7C%20Opera%20%7C%20Edge%20%7C%20Brave%20%7C%20Firefox&color=00d9f5&style=flat-square" alt="Browsers" />
  <img src="https://img.shields.io/static/v1?label=Languages&message=EN%20%7C%20IT%20%7C%20ES%20%7C%20FR%20%7C%20DE&color=38bdf8&style=flat-square" alt="Languages" />
  <img src="https://img.shields.io/static/v1?label=License&message=MIT&color=94a3b8&style=flat-square" alt="License" />
</p>

---

## ✨ Features

- **Universal PC & Console (PS5 / PS4 / Xbox) Support**: Runs directly inside your authenticated EA Web App tab and automatically detects your account's platform (`PC` or shared `PS5/Xbox` market), with dedicated Fodder/IF presets.
- **True Live Lowest BIN Verification (Zero False Positives)**: Before alerting any card, the radar clears EA's internal search cache and probes the **exact real lowest Buy Now** on your platform (top 3 BINs + supply count + price stability check).
- **3 Deal Modes**:
  - 🔨 **Undervalued Auctions**: Detects expiring auctions well below live BIN and shows the exact **`DO NOT BID OVER`** ceiling (including 5% EA tax + safety buffer).
  - ⚡ **59th-Minute BIN Snipes**: Sweeps freshly listed undervalued Buy Now cards.
  - 💎 **Rare Cards (Optional)**: Flags low-supply cards with large gaps between 1st and 2nd BIN.
- **Auto-Learning Active Promos**: Automatically discovers and remembers live promo rarity IDs on the market.
- **Live Deal Auto-Cleanup**: Batch-checks active deals every 8 seconds via `/trade/status` to update live bids/timers and automatically remove sold, expired, or outbid cards.
- **1-Click Open & Watchlist**:
  - `🔍 Open` opens the exact card directly inside EA's Transfer Market split view.
  - `⭐ Watch` adds auctions straight to your Transfer Targets (*Watchlist*).
- **Built-in Profit Tracker & Fodder Thermometer**: Tracks real net profit from your Transfer List and measures live 86–90 & TOTW/IF prices.
- **Expandable 2-Column Dashboard (`⤢`)**: Compact floating widget or wide 2-column view with smooth scrolling.
- **5 Built-in Languages**: 🇬🇧 English, 🇮🇹 Italiano, 🇪🇸 Español, 🇫🇷 Français, 🇩🇪 Deutsch (auto-detected from Web App URL / browser, or selectable in Settings).
- **Optional Alerts**: Sound chimes, browser desktop notifications, and optional **Telegram Bot** alerts (bring your own Bot Token & Chat ID).

---

## 🛡️ Safety & Disclaimer

> **Read-only Market Radar — NO Autobuyer, NO Autobidder.**
>
> This extension **never** buys, bids, or lists cards automatically. Every purchase or bid is performed manually by you inside the official EA Web App.
>
> - Built with humanized scan delays (`Safe` 2.8–4.5s, `Balanced` 1.8–2.8s, `Turbo` 1.2–1.9s) and automatic emergency stop on EA rate-limit responses (`429`, `458`, `512`, `521`, `401`).
> - Use `Safe` or `Balanced` speed to avoid temporary transfer market softbans.
> - Unofficial open-source community project, not affiliated with or endorsed by Electronic Arts.

---

## 🚀 Installation

### Chrome / Opera / Opera GX / Edge / Brave (Chromium)

1. **Download the ready-to-install ZIP (no Git needed!)**:
   - 👉 **[Download for Chrome / Opera / Edge / Brave (v2.0.2)](https://github.com/djrexishere91/fc27-market-radar-pro/releases/latest/download/fc27-market-radar-pro-v2.0.2-chrome-opera-edge-brave.zip)** *(or visit the [Releases page](https://github.com/djrexishere91/fc27-market-radar-pro/releases))*
   - Extract (unzip) the downloaded `.zip` into a folder anywhere on your PC/Mac.
2. Open your browser's Extensions page:
   - **Chrome**: `chrome://extensions/`
   - **Opera / Opera GX**: `opera://extensions/`
   - **Edge**: `edge://extensions/`
   - **Brave**: `brave://extensions/`
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the extracted folder.
5. Open the [EA Sports FC 27 Web App](https://www.ea.com/ea-sports-fc/ultimate-team/web-app/), log in, and click the **`FC RADAR`** pill in the bottom-right corner!

### Mozilla Firefox (v128+)

1. 👉 **[Download for Firefox (v2.0.2)](https://github.com/djrexishere91/fc27-market-radar-pro/releases/latest/download/fc27-market-radar-pro-v2.0.2-firefox.zip)** and unzip it.
2. Open `about:debugging#/runtime/this-firefox` in Firefox.
3. Click **Load Temporary Add-on...** and select `manifest.json` inside the extracted folder.
4. Open the EA Web App and log in.

---

## ⚙️ Optional Telegram Alerts

1. Create a bot via `@BotFather` on Telegram and copy your **Bot Token**.
2. Get your **Chat ID** (e.g. via `@userinfobot`).
3. In the extension's **⚙️ Settings** tab, enable **Telegram**, paste your **Bot Token** and **Chat ID**, and click **💾 Save Settings**. All credentials stay locally in your browser's storage.

---

## 📄 License

MIT License — see [LICENSE](LICENSE) for details.
