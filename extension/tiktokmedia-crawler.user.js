// ==UserScript==
// @name         TikTokMedia Quick Crawler (Safari iOS / iPadOS)
// @namespace    tiktokmedia.quickcrawler
// @version      2.1.0
// @description  Lưu nhanh video & hình ảnh từ X (Twitter), Pornhub và mọi trang web về server TikTokMedia với vòng tag kéo thả & chọn nhiều tag.
// @match        http://*/*
// @match        https://*/*
// @grant        GM_xmlhttpRequest
// @grant        GM.xmlHttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM.deleteValue
// @connect      *
// @run-at       document-idle
// ==/UserScript==

(function () {
  "use strict";
  if (window.__TIKTOKMEDIA_USERSCRIPT_V2) return;
  window.__TIKTOKMEDIA_USERSCRIPT_V2 = true;

  const HOST = window.location.hostname.toLowerCase();
  const IS_X = HOST === "x.com" || HOST.endsWith(".x.com") || HOST === "twitter.com" || HOST.endsWith(".twitter.com");
  const IS_PH = HOST === "pornhub.com" || HOST.endsWith(".pornhub.com");
  const IS_TIKTOK = HOST === "tiktok.com" || HOST.endsWith(".tiktok.com");

  // Storage wrapper tương thích Userscripts (iOS Safari), Stay, Tampermonkey, Violentmonkey
  const store = {
    async get(key, fallback = null) {
      try {
        if (typeof GM !== "undefined" && typeof GM.getValue === "function") {
          const v = await GM.getValue(key, fallback);
          return v === undefined ? fallback : v;
        }
        if (typeof GM_getValue === "function") {
          const v = GM_getValue(key, fallback);
          return v === undefined ? fallback : v;
        }
      } catch {}
      try {
        const raw = localStorage.getItem("tkc_us_" + key);
        return raw ? JSON.parse(raw) : fallback;
      } catch {
        return fallback;
      }
    },
    async set(key, value) {
      try {
        if (typeof GM !== "undefined" && typeof GM.setValue === "function") {
          await GM.setValue(key, value);
          return;
        }
        if (typeof GM_setValue === "function") {
          GM_setValue(key, value);
          return;
        }
      } catch {}
      try {
        localStorage.setItem("tkc_us_" + key, JSON.stringify(value));
      } catch {}
    },
    async remove(key) {
      try {
        if (typeof GM !== "undefined" && typeof GM.deleteValue === "function") {
          await GM.deleteValue(key);
          return;
        }
        if (typeof GM_deleteValue === "function") {
          GM_deleteValue(key);
          return;
        }
      } catch {}
      try {
        localStorage.removeItem("tkc_us_" + key);
      } catch {}
    },
  };

  function gmRequest({ method = "GET", url, headers = {}, data }) {
    const fn =
      (typeof GM !== "undefined" && typeof GM.xmlHttpRequest === "function" && GM.xmlHttpRequest) ||
      (typeof GM_xmlhttpRequest === "function" && GM_xmlhttpRequest);

    if (fn) {
      return new Promise((resolve, reject) => {
        fn({
          method,
          url,
          headers,
          data,
          timeout: 25000,
          onload: (res) => {
            let json = null;
            try {
              json = JSON.parse(res.responseText || "{}");
            } catch {}
            resolve({ status: res.status, ok: res.status >= 200 && res.status < 300, json, text: res.responseText });
          },
          onerror: () => reject(new Error("Không thể kết nối tới server (kiểm tra IP/Domain hoặc mạng LAN)")),
          ontimeout: () => reject(new Error("Hết thời gian kết nối tới server")),
        });
      });
    }

    return fetch(url, { method, headers, body: data }).then(async (res) => {
      const text = await res.text();
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {}
      return { status: res.status, ok: res.ok, json, text };
    });
  }

  function normalizeServerUrl(raw) {
    let u = String(raw || "").trim().replace(/\/+$/, "");
    if (!u) return "";
    if (!/^https?:\/\//i.test(u)) u = "http://" + u;
    return u;
  }

  let config = { serverUrl: "", token: "", user: null, tags: [], quickTags: [] };

  function isOwnServerPage() {
    if (!config.serverUrl) return false;
    try {
      return new URL(config.serverUrl).origin === window.location.origin;
    } catch {
      return false;
    }
  }

  async function loadConfig() {
    const [serverUrl, token, user, tags, quickTags] = await Promise.all([
      store.get("serverUrl", ""),
      store.get("token", ""),
      store.get("user", null),
      store.get("tags", []),
      store.get("quickTags", []),
    ]);
    config = {
      serverUrl: serverUrl || "",
      token: token || "",
      user: user || null,
      tags: Array.isArray(tags) ? tags : [],
      quickTags: Array.isArray(quickTags) ? quickTags : [],
    };
    return config;
  }

  async function refreshTagsFromServer() {
    if (!config.serverUrl || !config.token) return false;
    const headers = { Authorization: `Bearer ${config.token}`, Accept: "application/json" };
    const [tagsRes, cfgRes] = await Promise.all([
      gmRequest({ method: "GET", url: `${config.serverUrl}/api/tags?prioritizeVideo=true`, headers }),
      gmRequest({ method: "GET", url: `${config.serverUrl}/api/admin/extension/config`, headers }).catch(() => null),
    ]);

    if (tagsRes.status === 401 || tagsRes.status === 403) {
      await store.remove("token");
      await store.remove("user");
      config.token = "";
      config.user = null;
      return false;
    }

    if (tagsRes.ok && tagsRes.json?.success) {
      config.tags = (tagsRes.json.tags || []).map((t) => ({
        name: t.name,
        slug: t.slug,
        count: t.count || 0,
        videoCount: typeof t.videoCount === "number" ? t.videoCount : t.count || 0,
      }));
      await store.set("tags", config.tags);
    }

    if (cfgRes && cfgRes.ok && cfgRes.json?.success && Array.isArray(cfgRes.json.quickTags)) {
      config.quickTags = cfgRes.json.quickTags;
      await store.set("quickTags", config.quickTags);
    }
    return true;
  }

  function getTopVideoTags(limit = 8) {
    return [...(config.tags || [])]
      .sort((a, b) => (b.videoCount ?? b.count ?? 0) - (a.videoCount ?? a.count ?? 0) || (b.count ?? 0) - (a.count ?? 0))
      .slice(0, limit);
  }

  function getDefaultSiteTag(sourceUrl) {
    try {
      const host = new URL(sourceUrl || window.location.href).hostname.toLowerCase();
      if (host === "tiktok.com" || host.endsWith(".tiktok.com")) return "TikTok";
      if (host === "x.com" || host.endsWith(".x.com") || host === "twitter.com" || host.endsWith(".twitter.com")) return "X";
      if (host === "pornhub.com" || host.endsWith(".pornhub.com")) return "Pornhub";
      if (host === "redtube.com" || host.endsWith(".redtube.com")) return "RedTube";
      if (host === "youporn.com" || host.endsWith(".youporn.com")) return "YouPorn";
      if (host === "reddit.com" || host.endsWith(".reddit.com")) return "Reddit";
      if (host === "instagram.com" || host.endsWith(".instagram.com")) return "Instagram";
      if (host === "youtube.com" || host.endsWith(".youtube.com") || host === "youtu.be") return "YouTube";
      const parts = host.replace(/^(?:www|m|mobile|play)\./, "").split(".").filter(Boolean);
      return parts.length >= 2 ? parts[parts.length - 2] : parts[0] || "";
    } catch {
      return "";
    }
  }

  function getTagGroupLetter(name) {
    const trimmed = String(name || "").trim();
    if (!trimmed) return "#";
    const first = trimmed[0].normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "D").toUpperCase();
    return /^[A-Z]$/.test(first) ? first : "#";
  }

  function groupTagsAlpha(tags) {
    const sorted = [...tags].sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "vi", { sensitivity: "base" }));
    const map = new Map();
    sorted.forEach((t) => {
      const letter = getTagGroupLetter(t.name);
      if (!map.has(letter)) map.set(letter, []);
      map.get(letter).push(t);
    });
    return Array.from(map.entries())
      .sort(([a], [b]) => (a === "#" ? 1 : b === "#" ? -1 : a.localeCompare(b, "en")))
      .map(([letter, list]) => ({ letter, tags: list }));
  }

  function getRadialTags() {
    if (Array.isArray(config.quickTags) && config.quickTags.length > 0) {
      return config.quickTags.slice(0, 23).map((name) => ({ name }));
    }
    return getTopVideoTags(23);
  }

  // CSS tối ưu cho iPhone / iPad Safari (-webkit-touch-callout: none)
  const style = document.createElement("style");
  style.textContent = `
    .tkc-btn {
      position: absolute !important;
      right: -46px !important;
      bottom: 8px !important;
      width: 40px !important;
      height: 40px !important;
      border-radius: 9999px !important;
      background: rgba(10, 10, 10, 0.88) !important;
      color: #ffffff !important;
      border: 1.5px solid rgba(255, 255, 255, 0.3) !important;
      -webkit-backdrop-filter: blur(8px) !important;
      backdrop-filter: blur(8px) !important;
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.65) !important;
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      cursor: pointer !important;
      z-index: 9999 !important;
      padding: 0 !important;
      margin: 0 !important;
      -webkit-user-select: none !important;
      user-select: none !important;
      -webkit-touch-callout: none !important;
      touch-action: none !important;
      font-family: -apple-system, BlinkMacSystemFont, sans-serif !important;
      font-size: 16px !important;
      font-weight: 700 !important;
      transition: transform 0.14s ease, background 0.14s ease !important;
    }
    .tkc-btn.tkc-inside { right: 10px !important; bottom: 10px !important; }
    .tkc-btn.tkc-tiktok-bar { position: relative !important; right: auto !important; bottom: auto !important; margin: 8px auto 0 !important; width: 44px !important; height: 44px !important; z-index: 2147483640 !important; flex-shrink: 0 !important; }
    .tkc-btn.tkc-top-right { top: 12px !important; right: 12px !important; bottom: auto !important; z-index: 2147483640 !important; }
    .tkc-btn.tkc-saved { background: rgba(16, 185, 129, 0.95) !important; border-color: #6ee7b7 !important; color: #000 !important; }
    .tkc-toast {
      position: fixed; top: max(16px, env(safe-area-inset-top)); left: 50%; transform: translateX(-50%);
      background: #0a0a0a; color: #fff; border: 1px solid #10b981; border-radius: 12px;
      padding: 10px 16px; font-size: 13px; font-weight: 600; z-index: 2147483647;
      box-shadow: 0 12px 36px rgba(0,0,0,0.8); display: none; max-width: 90vw; text-align: center;
      font-family: -apple-system, BlinkMacSystemFont, sans-serif;
    }
    .tkc-radial-overlay {
      position: fixed; inset: 0; background: rgba(0,0,0,0.55); -webkit-backdrop-filter: blur(3px); backdrop-filter: blur(3px);
      z-index: 2147483646; display: none; pointer-events: none; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none;
      font-family: -apple-system, BlinkMacSystemFont, sans-serif;
    }
    .tkc-radial-center { position: absolute; width: 0; height: 0; }
    .tkc-radial-dot {
      position: absolute; width: 44px; height: 44px; transform: translate(-50%,-50%);
      border-radius: 9999px; border: 2px dashed rgba(255,255,255,0.35); background: rgba(0,0,0,0.5);
    }
    .tkc-radial-pill {
      position: absolute; transform: translate(-50%,-50%); padding: 7px 13px; border-radius: 9999px;
      font-size: 12px; font-weight: 700; white-space: nowrap; background: rgba(15,15,18,0.96);
      color: #f5f5f5; border: 1px solid rgba(255,255,255,0.22); box-shadow: 0 6px 20px rgba(0,0,0,0.55);
      transition: transform 0.1s, background 0.1s, color 0.1s;
    }
    .tkc-radial-pill.outer {
      padding: 6px 11px;
      font-size: 11px;
      background: rgba(24, 24, 30, 0.94);
      border-color: rgba(147, 197, 253, 0.32);
    }
    .tkc-radial-pill.active { background: #fff; color: #000; border-color: #fff; transform: translate(-50%,-50%) scale(1.22); }
    .tkc-popover {
      position: fixed; width: min(310px, calc(100vw - 24px)); max-height: 70vh;
      background: rgba(12,12,14,0.98); color: #fff; border: 1px solid rgba(255,255,255,0.18);
      border-radius: 18px; padding: 13px; z-index: 2147483647; box-shadow: 0 18px 50px rgba(0,0,0,0.85);
      -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px); display: none; flex-direction: column; gap: 10px;
      font-family: -apple-system, BlinkMacSystemFont, sans-serif;
    }
    .tkc-popover-head { display: flex; align-items: center; justify-content: space-between; font-size: 12px; font-weight: 700; gap: 6px; }
    .tkc-icon-btn { background: transparent; border: none; color: #a3a3a3; cursor: pointer; font-size: 15px; padding: 4px 6px; border-radius: 8px; }
    .tkc-popover-list { display: flex; flex-direction: column; gap: 8px; overflow-y: auto; max-height: 240px; -webkit-overflow-scrolling: touch; }
    .tkc-group-row { display: flex; align-items: flex-start; gap: 6px; }
    .tkc-group-letter { width: 20px; height: 20px; margin-top: 2px; flex-shrink: 0; border-radius: 6px; background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.15); color: #e5e5e5; font-size: 10px; font-weight: 700; display: flex; align-items: center; justify-content: center; }
    .tkc-group-chips { display: flex; flex-wrap: wrap; gap: 5px; flex: 1; }
    .tkc-top5-box { padding-bottom: 8px; border-bottom: 1px solid rgba(255,255,255,0.1); display: flex; flex-direction: column; gap: 5px; }
    .tkc-top5-label { font-size: 10px; font-weight: 700; color: #fbbf24; text-transform: uppercase; letter-spacing: 0.04em; }
    .tkc-tag-chip {
      padding: 6px 11px; border-radius: 9999px; background: #1f1f23; border: 1px solid rgba(255,255,255,0.12);
      color: #f5f5f5; font-size: 12px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 5px;
    }
    .tkc-tag-chip.selected { background: #ffffff; color: #000000; border-color: #ffffff; }
    .tkc-tag-count { font-size: 10px; opacity: 0.65; }
    .tkc-input-row { display: flex; gap: 6px; }
    .tkc-input {
      flex: 1; padding: 9px 10px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.16);
      background: #18181b; color: #fff; font-size: 14px; outline: none;
    }
    .tkc-submit { padding: 9px 13px; border-radius: 10px; border: none; background: #2563eb; color: #fff; font-size: 13px; font-weight: 700; cursor: pointer; }
    .tkc-modal-backdrop {
      position: fixed; inset: 0; background: rgba(0,0,0,0.75); -webkit-backdrop-filter: blur(4px); backdrop-filter: blur(4px);
      z-index: 2147483647; display: none; align-items: center; justify-content: center; padding: 16px;
      font-family: -apple-system, BlinkMacSystemFont, sans-serif;
    }
    .tkc-modal {
      width: 100%; max-width: 340px; background: #0d0d0f; color: #fff; border: 1px solid rgba(255,255,255,0.16);
      border-radius: 18px; padding: 18px; box-shadow: 0 20px 60px rgba(0,0,0,0.85);
    }
    .tkc-modal h3 { font-size: 15px; font-weight: 700; margin: 0 0 4px; }
    .tkc-modal p { font-size: 12px; color: #a3a3a3; margin: 0 0 12px; }
    .tkc-modal label { display: block; font-size: 11px; color: #a3a3a3; margin: 8px 0 4px; font-weight: 600; }
    .tkc-modal input {
      width: 100%; padding: 10px 12px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.15);
      background: #18181b; color: #fff; font-size: 14px; box-sizing: border-box; outline: none;
    }
    .tkc-modal-err { color: #f87171; font-size: 12px; margin-top: 8px; display: none; }
    .tkc-modal-btns { display: flex; gap: 8px; margin-top: 14px; }
    .tkc-modal-btns button { flex: 1; padding: 10px; border-radius: 10px; border: none; font-size: 13px; font-weight: 700; cursor: pointer; }
  `;
  document.documentElement.appendChild(style);

  // Toast
  const toastEl = document.createElement("div");
  toastEl.className = "tkc-toast";
  document.body.appendChild(toastEl);
  let toastTimer = null;
  function showToast(text, isError = false) {
    toastEl.textContent = text;
    toastEl.style.borderColor = isError ? "#ef4444" : "#10b981";
    toastEl.style.display = "block";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.style.display = "none"; }, 3200);
  }

  // Modal cấu hình Server & Đăng nhập Admin
  const loginBackdrop = document.createElement("div");
  loginBackdrop.className = "tkc-modal-backdrop";
  loginBackdrop.innerHTML = `
    <div class="tkc-modal">
      <h3>Cấu hình TikTokMedia (Admin)</h3>
      <p>Nhập IP/Domain server và tài khoản Admin trước khi lưu video/ảnh.</p>
      <form id="tkc-us-login">
        <label>IP / Domain Server</label>
        <input id="tkc-srv" type="url" placeholder="http://192.168.1.10:6789" required />
        <label>Tài khoản Admin (Username / Email)</label>
        <input id="tkc-user" type="text" placeholder="admin" required />
        <label>Mật khẩu</label>
        <input id="tkc-pass" type="password" placeholder="••••••••" required />
        <div id="tkc-login-err" class="tkc-modal-err"></div>
        <div class="tkc-modal-btns">
          <button type="button" id="tkc-cancel" style="background:#27272a;color:#e4e4e7;">Đóng</button>
          <button type="submit" id="tkc-ok" style="background:#ffffff;color:#000000;">Đăng nhập</button>
        </div>
      </form>
    </div>
  `;
  document.body.appendChild(loginBackdrop);

  let afterLoginCallback = null;
  function openLoginModal(onSuccess) {
    afterLoginCallback = onSuccess || null;
    loginBackdrop.querySelector("#tkc-srv").value = config.serverUrl || "";
    loginBackdrop.querySelector("#tkc-user").value = config.user?.username || "";
    loginBackdrop.querySelector("#tkc-login-err").style.display = "none";
    loginBackdrop.style.display = "flex";
  }

  loginBackdrop.addEventListener("click", (e) => {
    if (e.target === loginBackdrop) loginBackdrop.style.display = "none";
  });
  loginBackdrop.querySelector("#tkc-cancel").addEventListener("click", () => {
    loginBackdrop.style.display = "none";
  });
  loginBackdrop.querySelector("#tkc-us-login").addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = loginBackdrop.querySelector("#tkc-login-err");
    const okBtn = loginBackdrop.querySelector("#tkc-ok");
    errEl.style.display = "none";
    okBtn.disabled = true;
    okBtn.textContent = "Đang kết nối...";

    try {
      const serverUrl = normalizeServerUrl(loginBackdrop.querySelector("#tkc-srv").value);
      const identifier = loginBackdrop.querySelector("#tkc-user").value.trim();
      const password = loginBackdrop.querySelector("#tkc-pass").value;

      const res = await gmRequest({
        method: "POST",
        url: `${serverUrl}/api/auth/login`,
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        data: JSON.stringify({ identifier, password, requireAdmin: true }),
      });

      if (!res.ok || !res.json?.success || !res.json?.token) {
        throw new Error(res.json?.error || `Đăng nhập thất bại (HTTP ${res.status})`);
      }

      config.serverUrl = serverUrl;
      config.token = res.json.token;
      config.user = res.json.user;
      await Promise.all([
        store.set("serverUrl", serverUrl),
        store.set("token", res.json.token),
        store.set("user", res.json.user),
      ]);
      await refreshTagsFromServer();

      loginBackdrop.querySelector("#tkc-pass").value = "";
      loginBackdrop.style.display = "none";
      showToast(`✓ Đã kết nối (${res.json.user.username})`);
      if (afterLoginCallback) {
        const fn = afterLoginCallback;
        afterLoginCallback = null;
        fn();
      }
    } catch (err) {
      errEl.textContent = err?.message || "Lỗi đăng nhập";
      errEl.style.display = "block";
    } finally {
      okBtn.disabled = false;
      okBtn.textContent = "Đăng nhập";
    }
  });

  // Radial Tag Wheel
  const radialOverlay = document.createElement("div");
  radialOverlay.className = "tkc-radial-overlay";
  const radialCenter = document.createElement("div");
  radialCenter.className = "tkc-radial-center";
  radialOverlay.appendChild(radialCenter);
  document.body.appendChild(radialOverlay);

  const INNER_COUNT = 8;
  let radialPills = [];
  let holdState = null;

  function openRadialWheel(clientX, clientY) {
    const tags = getRadialTags();
    if (tags.length === 0) return false;

    const innerTags = tags.slice(0, INNER_COUNT);
    const outerTags = tags.slice(INNER_COUNT, 23);
    const hasOuter = outerTags.length > 0;
    const isNarrow = window.innerWidth < 460;
    const innerR = isNarrow ? 78 : 88;
    const outerR = isNarrow ? 154 : 176;
    const maxR = hasOuter ? outerR : innerR;

    const padX = Math.min(maxR + 48, Math.floor(window.innerWidth / 2) - 8);
    const padY = Math.min(maxR + 36, Math.floor(window.innerHeight / 2) - 8);
    const cx = Math.max(padX, Math.min(window.innerWidth - padX, clientX));
    const cy = Math.max(padY, Math.min(window.innerHeight - padY, clientY));
    radialCenter.style.left = `${cx}px`;
    radialCenter.style.top = `${cy}px`;
    radialCenter.innerHTML = `<div class="tkc-radial-dot"></div>`;
    radialPills = [];

    const placeRing = (ringTags, radius, isOuter) => {
      const n = ringTags.length;
      // Bắt đầu đúng từ đỉnh 12 giờ (-90°) và xoay theo chiều kim đồng hồ
      ringTags.forEach((t, idx) => {
        const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / n;
        const x = Math.round(radius * Math.cos(angle));
        const y = Math.round(radius * Math.sin(angle));
        const pill = document.createElement("div");
        pill.className = isOuter ? "tkc-radial-pill outer" : "tkc-radial-pill";
        pill.style.left = `${x}px`;
        pill.style.top = `${y}px`;
        pill.textContent = `#${t.name}`;
        radialCenter.appendChild(pill);
        radialPills.push({ pill, x, y, tag: t.name });
      });
    };

    placeRing(innerTags, innerR, false);
    if (hasOuter) {
      placeRing(outerTags, outerR, true);
    }

    holdState.centerX = cx;
    holdState.centerY = cy;
    radialOverlay.style.display = "block";
    return true;
  }

  // Click Popover (toàn bộ tag, chọn nhiều tag, có nút cài đặt server ⚙️)
  const popover = document.createElement("div");
  popover.className = "tkc-popover";
  popover.innerHTML = `
    <div class="tkc-popover-head">
      <span class="tkc-popover-title">Chọn tag</span>
      <div>
        <button type="button" class="tkc-icon-btn tkc-refresh-btn" title="Làm mới tag">↻</button>
        <button type="button" class="tkc-icon-btn tkc-cfg-btn" title="Cấu hình server / Admin">⚙</button>
        <button type="button" class="tkc-icon-btn tkc-popover-close">&times;</button>
      </div>
    </div>
    <div class="tkc-popover-list"></div>
    <form class="tkc-input-row">
      <input class="tkc-input" type="text" placeholder="Thêm tag mới (phẩy)..." />
      <button class="tkc-submit" type="submit">Lưu</button>
    </form>
  `;
  document.body.appendChild(popover);

  let activePopoverTarget = null;
  let selectedPopoverTags = new Set();

  function updatePopoverSaveBtn() {
    const saveBtn = popover.querySelector(".tkc-submit");
    const count = selectedPopoverTags.size;
    saveBtn.textContent = count > 0 ? `Lưu (${count})` : "Lưu";
  }

  function closePopover() {
    popover.style.display = "none";
    activePopoverTarget = null;
    selectedPopoverTags.clear();
  }

  popover.querySelector(".tkc-popover-close").addEventListener("click", closePopover);
  popover.querySelector(".tkc-cfg-btn").addEventListener("click", () => {
    const target = activePopoverTarget;
    closePopover();
    openLoginModal(() => {
      if (target) openTagPopover(target.btn, target.getMedia);
    });
  });
  popover.querySelector(".tkc-refresh-btn").addEventListener("click", async () => {
    const ok = await refreshTagsFromServer();
    if (ok && activePopoverTarget) {
      openTagPopover(activePopoverTarget.btn, activePopoverTarget.getMedia);
      showToast("✓ Đã làm mới danh sách tag");
    }
  });
  popover.querySelector(".tkc-input-row").addEventListener("submit", (e) => {
    e.preventDefault();
    if (!activePopoverTarget) return;
    const inp = popover.querySelector(".tkc-input");
    const customTags = inp.value
      .split(",")
      .map((s) => s.trim().replace(/^#/, ""))
      .filter(Boolean);
    const finalTags = Array.from(new Set([...selectedPopoverTags, ...customTags]));
    if (finalTags.length === 0) {
      showToast("Vui lòng chọn hoặc nhập ít nhất 1 tag", true);
      return;
    }
    const target = activePopoverTarget;
    inp.value = "";
    closePopover();
    saveMediaToServer(target.btn, target.getMedia(), finalTags);
  });

  document.addEventListener("pointerdown", (e) => {
    if (popover.style.display === "flex" && !popover.contains(e.target) && !e.target.closest(".tkc-btn")) {
      closePopover();
    }
  });

  function openTagPopover(btn, getMedia) {
    activePopoverTarget = { btn, getMedia };
    selectedPopoverTags = new Set();
    const defaultSiteTag = getDefaultSiteTag(getMedia()?.sourceUrl);
    if (defaultSiteTag) selectedPopoverTags.add(defaultSiteTag);
    updatePopoverSaveBtn();

    const listEl = popover.querySelector(".tkc-popover-list");
    listEl.innerHTML = "";
    const allTags = getTopVideoTags(config.tags.length || 9999);
    popover.querySelector(".tkc-popover-title").textContent = `Chọn tag (${allTags.length})${defaultSiteTag ? ` · +${defaultSiteTag}` : ""}`;

    const makeChip = (t) => {
      const chip = document.createElement("button");
      chip.type = "button";
      const isInitSelected = Array.from(selectedPopoverTags).some((s) => s.toLowerCase() === t.name.toLowerCase());
      chip.className = isInitSelected ? "tkc-tag-chip selected" : "tkc-tag-chip";
      chip.dataset.tagName = t.name;
      chip.innerHTML = `<span>#${t.name}</span><span class="tkc-tag-count">${t.videoCount ?? t.count ?? 0}</span>`;
      chip.addEventListener("click", () => {
        const existingKey = Array.from(selectedPopoverTags).find((s) => s.toLowerCase() === t.name.toLowerCase());
        if (existingKey) selectedPopoverTags.delete(existingKey);
        else selectedPopoverTags.add(t.name);
        listEl.querySelectorAll(".tkc-tag-chip").forEach((el) => {
          const active = Array.from(selectedPopoverTags).some((s) => s.toLowerCase() === (el.dataset.tagName || "").toLowerCase());
          el.classList.toggle("selected", active);
        });
        updatePopoverSaveBtn();
      });
      return chip;
    };

    if (allTags.length === 0) {
      listEl.innerHTML = `<span style="font-size:12px;color:#737373;">Chưa có tag nào. Nhập tag mới bên dưới.</span>`;
    } else {
      const top5Box = document.createElement("div");
      top5Box.className = "tkc-top5-box";
      top5Box.innerHTML = `<div class="tkc-top5-label">🔥 Top 5 nhiều nhất</div>`;
      const top5Chips = document.createElement("div");
      top5Chips.className = "tkc-group-chips";
      allTags.slice(0, 5).forEach((t) => top5Chips.appendChild(makeChip(t)));
      top5Box.appendChild(top5Chips);
      listEl.appendChild(top5Box);

      groupTagsAlpha(allTags).forEach(({ letter, tags: gTags }) => {
        const row = document.createElement("div");
        row.className = "tkc-group-row";
        const badge = document.createElement("span");
        badge.className = "tkc-group-letter";
        badge.textContent = letter;
        const chipsWrap = document.createElement("div");
        chipsWrap.className = "tkc-group-chips";
        gTags.forEach((t) => chipsWrap.appendChild(makeChip(t)));
        row.appendChild(badge);
        row.appendChild(chipsWrap);
        listEl.appendChild(row);
      });
    }

    const rect = btn.getBoundingClientRect();
    const popW = Math.min(310, window.innerWidth - 24);
    const popH = 360;
    const left = Math.max(12, Math.min(window.innerWidth - popW - 12, rect.right - popW));
    const top = rect.top > popH + 16 ? rect.top - popH - 8 : Math.min(window.innerHeight - popH - 12, rect.bottom + 8);
    popover.style.left = `${left}px`;
    popover.style.top = `${Math.max(12, top)}px`;
    popover.style.display = "flex";
  }

  async function saveMediaToServer(btn, media, tags) {
    if (!media || !media.sourceUrl) {
      showToast("Không tìm thấy đường dẫn bài viết/video", true);
      return;
    }
    const siteTag = getDefaultSiteTag(media.sourceUrl);
    const mergedTags = [...(tags || [])];
    if (siteTag && !mergedTags.some((t) => t.toLowerCase() === siteTag.toLowerCase())) {
      mergedTags.push(siteTag);
    }

    const prevText = btn.textContent;
    btn.textContent = "…";

    try {
      const res = await gmRequest({
        method: "POST",
        url: `${config.serverUrl}/api/admin/media`,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${config.token}`,
          Accept: "application/json",
        },
        data: JSON.stringify({
          ...(media.type ? { type: media.type } : {}),
          sourceType: media.sourceType,
          sourceUrl: media.sourceUrl,
          mediaUrl: media.mediaUrl || "",
          thumbnailUrl: media.thumbnailUrl || null,
          title: media.title || document.title,
          storageMode: "DIRECT_LINK",
          tags: mergedTags,
        }),
      });

      if (res.status === 401 || res.status === 403) {
        btn.textContent = prevText;
        await store.remove("token");
        config.token = "";
        openLoginModal(() => saveMediaToServer(btn, media, mergedTags));
        return;
      }

      if (!res.ok || !res.json?.success) {
        throw new Error(res.json?.error || `Lỗi lưu media (HTTP ${res.status})`);
      }

      btn.textContent = "✓";
      btn.classList.add("tkc-saved");
      const countTxt = res.json.count > 1 ? `${res.json.count} media ` : "";
      showToast(`✓ Đã lưu ${countTxt}với tag ${mergedTags.map((t) => "#" + t).join(", ")}`);
      refreshTagsFromServer().catch(() => {});
      setTimeout(() => {
        btn.textContent = "⚡";
        btn.classList.remove("tkc-saved");
      }, 2500);
    } catch (err) {
      btn.textContent = prevText;
      showToast(`Lỗi: ${err?.message || "Không thể lưu"}`, true);
    }
  }

  // Chặn click lọt xuống post phía dưới
  let suppressClickUntil = 0;
  document.addEventListener(
    "click",
    (e) => {
      if (Date.now() < suppressClickUntil) {
        if (e.target.closest(".tkc-popover") || e.target.closest(".tkc-modal-backdrop")) return;
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
      }
    },
    true
  );

  function createCircularButton(getMedia) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tkc-btn";
    btn.textContent = "⚡";

    const stopAll = (e) => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
    };
    ["click", "mousedown", "mouseup", "touchstart", "touchend", "contextmenu"].forEach((evt) => {
      btn.addEventListener(evt, stopAll, { passive: false });
    });

    btn.addEventListener("pointerdown", (e) => {
      stopAll(e);
      suppressClickUntil = Date.now() + 650;
      try { btn.setPointerCapture(e.pointerId); } catch {}
      closePopover();

      if (!config.serverUrl || !config.token) {
        openLoginModal(() => openTagPopover(btn, getMedia));
        return;
      }

      const startX = e.clientX;
      const startY = e.clientY;
      holdState = {
        btn,
        pointerId: e.pointerId,
        getMedia,
        isHolding: false,
        centerX: startX,
        centerY: startY,
        selectedIndex: null,
        holdTimer: setTimeout(() => {
          if (!holdState) return;
          if (openRadialWheel(startX, startY)) {
            holdState.isHolding = true;
          } else {
            openTagPopover(btn, getMedia);
            holdState = null;
          }
        }, 180),
      };
    });

    return btn;
  }

  window.addEventListener("pointermove", (e) => {
    if (!holdState || !holdState.isHolding) return;
    const dx = e.clientX - holdState.centerX;
    const dy = e.clientY - holdState.centerY;
    const dist = Math.hypot(dx, dy);

    if (dist < 28) {
      if (holdState.selectedIndex !== null) {
        radialPills[holdState.selectedIndex]?.pill.classList.remove("active");
        holdState.selectedIndex = null;
      }
      return;
    }

    let closest = 0;
    let minD = Infinity;
    radialPills.forEach((p, idx) => {
      const d = Math.hypot(dx - p.x, dy - p.y);
      if (d < minD) { minD = d; closest = idx; }
    });

    if (holdState.selectedIndex !== closest) {
      if (holdState.selectedIndex !== null) radialPills[holdState.selectedIndex]?.pill.classList.remove("active");
      holdState.selectedIndex = closest;
      radialPills[closest]?.pill.classList.add("active");
    }
  });

  window.addEventListener("pointerup", (e) => {
    if (!holdState) return;
    e.preventDefault();
    e.stopPropagation();
    suppressClickUntil = Date.now() + 500;
    const st = holdState;
    holdState = null;
    if (st.holdTimer) clearTimeout(st.holdTimer);
    try { st.btn.releasePointerCapture(st.pointerId); } catch {}

    if (st.isHolding) {
      radialOverlay.style.display = "none";
      if (st.selectedIndex !== null && radialPills[st.selectedIndex]) {
        saveMediaToServer(st.btn, st.getMedia(), [radialPills[st.selectedIndex].tag]);
      }
    } else {
      openTagPopover(st.btn, st.getMedia);
    }
  });

  function attachButtonToContainer(container, getMedia) {
    if (!container || container.dataset.tkcAttached === "1") return;
    let host = container;
    const cStyle = window.getComputedStyle(host);
    if ((cStyle.overflow === "hidden" || cStyle.overflowX === "hidden") && host.parentElement) {
      const pStyle = window.getComputedStyle(host.parentElement);
      if (pStyle.overflow !== "hidden" && pStyle.overflowX !== "hidden") host = host.parentElement;
    }
    if (host.dataset.tkcAttached === "1") return;

    const hostStyle = window.getComputedStyle(host);
    if (hostStyle.position === "static") host.style.position = "relative";
    host.dataset.tkcAttached = "1";
    container.dataset.tkcAttached = "1";

    const btn = createCircularButton(getMedia);
    const rect = host.getBoundingClientRect();
    const isClipped = hostStyle.overflow === "hidden" || hostStyle.overflowX === "hidden";
    const hasSpaceRight = window.innerWidth - rect.right >= 48;
    if (isClipped || !hasSpaceRight) btn.classList.add("tkc-inside");
    host.appendChild(btn);
  }

  function scanTwitter() {
    document.querySelectorAll('article[data-testid="tweet"]').forEach((article) => {
      const hasVideo = Boolean(article.querySelector('video, [data-testid="videoPlayer"]'));
      const hasPhoto = Boolean(article.querySelector('img[src*="pbs.twimg.com/media"]'));
      if (!hasVideo && !hasPhoto) return;

      attachButtonToContainer(article, () => {
        const statusLink = article.querySelector('a[href*="/status/"]');
        let sourceUrl = window.location.href;
        if (statusLink?.getAttribute("href")) {
          try { sourceUrl = new URL(statusLink.getAttribute("href"), "https://x.com").toString(); } catch {}
        }
        const textEl = article.querySelector('[data-testid="tweetText"]');
        return { sourceType: "X_TWITTER", sourceUrl, title: (textEl?.innerText || document.title || "").slice(0, 140).trim() };
      });
    });
  }

  function scanPornhub() {
    if (window.location.pathname.includes("/view_video.php")) {
      const playerBox = document.querySelector("#player, .video-wrapper, #vpContentContainer");
      if (playerBox) {
        attachButtonToContainer(playerBox, () => ({
          sourceType: "DIRECT_LINK",
          sourceUrl: window.location.href,
          title: document.querySelector("h1.title, .title-container h1")?.textContent?.trim() || document.title,
        }));
      }
    }
    document.querySelectorAll("li.pcVideoListItem, .videoBox").forEach((card) => {
      const linkEl = card.querySelector('a[href*="/view_video.php?viewkey="]');
      if (!linkEl) return;
      const thumbWrap = card.querySelector(".phimage, .img, .wrap") || card;
      attachButtonToContainer(thumbWrap, () => {
        const img = card.querySelector("img");
        return {
          sourceType: "DIRECT_LINK",
          sourceUrl: new URL(linkEl.getAttribute("href"), window.location.origin).toString(),
          thumbnailUrl: img?.getAttribute("data-src") || img?.getAttribute("src") || null,
          title: linkEl.getAttribute("title") || card.querySelector(".title a")?.textContent?.trim() || "Pornhub Video",
        };
      });
    });
  }

  function scanGenericWeb() {
    document.querySelectorAll("video").forEach((v) => {
      const rect = v.getBoundingClientRect();
      if (rect.width < 160 || rect.height < 100) return;
      const container = v.closest("[data-player], .player, .video-wrapper, .video-container") || v.parentElement;
      if (!container) return;
      attachButtonToContainer(container, () => {
        let src = v.currentSrc || v.src || v.querySelector("source")?.src || "";
        if (src.startsWith("blob:")) src = "";
        return { type: "VIDEO", sourceType: "DIRECT_LINK", sourceUrl: window.location.href, mediaUrl: src, thumbnailUrl: v.poster || null, title: document.title };
      });
    });
    document.querySelectorAll("iframe").forEach((iframe) => {
      const src = (iframe.getAttribute("src") || "").toLowerCase();
      if (!src || !/(player|embed|watch|video|stream|haiten|m3u8|vimeo|dailymotion)/i.test(src)) return;
      const rect = iframe.getBoundingClientRect();
      if (rect.width < 260 || rect.height < 160) return;
      if (iframe.parentElement) {
        attachButtonToContainer(iframe.parentElement, () => ({ type: "VIDEO", sourceType: "DIRECT_LINK", sourceUrl: window.location.href, mediaUrl: "", title: document.title }));
      }
    });
    document.querySelectorAll("img").forEach((img) => {
      const imgSrc = img.currentSrc || img.src || "";
      if (!imgSrc || !/^https?:\/\//i.test(imgSrc)) return;
      if (/(\.svg$|favicon|avatar|logo|emoji|icon)/i.test(imgSrc)) return;
      const rect = img.getBoundingClientRect();
      if ((img.naturalWidth || 0) < 300 || (img.naturalHeight || 0) < 220 || rect.width < 160 || rect.height < 120) return;
      const container = img.parentElement;
      if (!container || container.dataset.tkcAttached === "1" || container.querySelector("video")) return;
      const parentLink = img.closest("a[href]");
      attachButtonToContainer(container, () => {
        let sourceUrl = window.location.href;
        if (parentLink?.getAttribute("href")) {
          try {
            const u = new URL(parentLink.getAttribute("href"), window.location.href);
            if (u.protocol === "http:" || u.protocol === "https:") sourceUrl = u.href;
          } catch {}
        }
        return { type: "IMAGE", sourceType: "DIRECT_LINK", sourceUrl, mediaUrl: imgSrc, thumbnailUrl: imgSrc, title: img.alt?.trim() || document.title };
      });
    });
  }

  function extractTikTokUrlFromElement(container) {
    if (/\/(?:video|photo)\/\d+/.test(window.location.pathname)) return window.location.href;
    const directLink = container.querySelector('a[href*="/video/"], a[href*="/photo/"]');
    if (directLink?.getAttribute("href")) {
      try { return new URL(directLink.getAttribute("href"), "https://www.tiktok.com").toString(); } catch {}
    }
    const wrapperWithId = container.querySelector('[id^="xgwrapper-"]') || container.closest('[id^="xgwrapper-"]') || container;
    const idMatch = (wrapperWithId.id || "").match(/(\d{15,22})/);
    const authorLink = container.querySelector('a[href^="/@"], a[href*="tiktok.com/@"]');
    if (idMatch && authorLink?.getAttribute("href")) {
      const userMatch = authorLink.getAttribute("href").match(/@[a-zA-Z0-9._]+/);
      if (userMatch) return `https://www.tiktok.com/${userMatch[0]}/video/${idMatch[1]}`;
    }
    if (idMatch) return `https://www.tiktok.com/@tiktok/video/${idMatch[1]}`;
    return window.location.href;
  }

  function scanTikTok() {
    document
      .querySelectorAll('article, [data-e2e="recommend-list-item-container"], [data-e2e="browse-video"], [data-e2e="detail-video"]')
      .forEach((item) => {
        if (item.dataset.tkcAttached === "1") return;
        const video = item.querySelector("video");
        if (!video) return;
        const rect = video.getBoundingClientRect();
        if (rect.width < 140 || rect.height < 140) return;

        const getMedia = () => {
          const desc = item.querySelector('[data-e2e="video-desc"], [data-e2e="browse-video-desc"]')?.textContent?.trim() || document.title;
          return { sourceType: "TIKTOK", sourceUrl: extractTikTokUrlFromElement(item), mediaUrl: "", title: desc.slice(0, 140) };
        };

        const likeIcon = item.querySelector('[data-e2e="like-icon"], [data-e2e="browse-like-icon"]');
        const actionBar = likeIcon?.closest("button")?.parentElement;
        if (actionBar && actionBar.dataset.tkcAttached !== "1") {
          actionBar.dataset.tkcAttached = "1";
          item.dataset.tkcAttached = "1";
          const btn = createCircularButton(getMedia);
          btn.classList.add("tkc-tiktok-bar");
          actionBar.appendChild(btn);
          return;
        }

        if (window.getComputedStyle(item).position === "static") item.style.position = "relative";
        item.dataset.tkcAttached = "1";
        const btn = createCircularButton(getMedia);
        btn.classList.add("tkc-top-right");
        item.appendChild(btn);
      });
    document
      .querySelectorAll('[data-e2e="user-post-item"], [data-e2e="search_top-item"], [data-e2e="explore-item"]')
      .forEach((card) => {
        if (card.dataset.tkcAttached === "1") return;
        const link = card.querySelector('a[href*="/video/"], a[href*="/photo/"]');
        if (!link?.getAttribute("href")) return;
        if (window.getComputedStyle(card).position === "static") card.style.position = "relative";
        card.dataset.tkcAttached = "1";
        const btn = createCircularButton(() => {
          const img = card.querySelector("img");
          return {
            sourceType: "TIKTOK",
            sourceUrl: new URL(link.getAttribute("href"), "https://www.tiktok.com").toString(),
            mediaUrl: "",
            thumbnailUrl: img?.src || null,
            title: img?.alt?.trim() || card.textContent?.trim()?.slice(0, 120) || "TikTok Video",
          };
        });
        btn.classList.add("tkc-top-right");
        card.appendChild(btn);
      });
  }

  function scanPage() {
    if (isOwnServerPage()) return;
    if (IS_X) scanTwitter();
    else if (IS_PH) scanPornhub();
    else if (IS_TIKTOK) scanTikTok();
    else scanGenericWeb();
  }

  loadConfig().then(() => {
    if (config.serverUrl && config.token) refreshTagsFromServer().catch(() => {});
    scanPage();
    let timer = null;
    new MutationObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(scanPage, 400);
    }).observe(document.body, { childList: true, subtree: true });
  });
})();
