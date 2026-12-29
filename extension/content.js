(function () {
  if (window.__TIKTOKMEDIA_CRAWLER_V2) return;
  window.__TIKTOKMEDIA_CRAWLER_V2 = true;

  const HOST = window.location.hostname.toLowerCase();
  const IS_X = HOST === "x.com" || HOST.endsWith(".x.com") || HOST === "twitter.com" || HOST.endsWith(".twitter.com");
  const IS_PH = HOST === "pornhub.com" || HOST.endsWith(".pornhub.com");
  const IS_TIKTOK = HOST === "tiktok.com" || HOST.endsWith(".tiktok.com");

  let config = { serverUrl: "", token: "", user: null, tags: [], quickTags: [] };

  function isOwnServerPage() {
    if (!config.serverUrl) return false;
    try {
      return new URL(config.serverUrl).origin === window.location.origin;
    } catch {
      return false;
    }
  }

  function loadConfig(cb) {
    chrome.runtime.sendMessage({ type: "GET_CONFIG" }, (res) => {
      if (res && res.ok) {
        config = {
          serverUrl: res.serverUrl || "",
          token: res.token || "",
          user: res.user || null,
          tags: Array.isArray(res.tags) ? res.tags : [],
          quickTags: Array.isArray(res.quickTags) ? res.quickTags : [],
        };
      }
      if (cb) cb(config);
    });
  }

  function getTopVideoTags(limit = 8) {
    const sorted = [...(config.tags || [])].sort(
      (a, b) => (b.videoCount ?? b.count ?? 0) - (a.videoCount ?? a.count ?? 0) || (b.count ?? 0) - (a.count ?? 0)
    );
    return sorted.slice(0, limit);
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
    const first = trimmed[0]
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[đĐ]/g, "D")
      .toUpperCase();
    return /^[A-Z]$/.test(first) ? first : "#";
  }

  function groupTagsAlpha(tags) {
    const sorted = [...tags].sort((a, b) =>
      String(a.name || "").localeCompare(String(b.name || ""), "vi", { sensitivity: "base" })
    );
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

  // Đồng bộ config khi mở trang & khi storage thay đổi
  loadConfig((cfg) => {
    if (cfg.serverUrl && cfg.token) {
      chrome.runtime.sendMessage({ type: "REFRESH_TAGS" }, (r) => {
        if (r && r.ok) {
          if (Array.isArray(r.tags)) config.tags = r.tags;
          if (Array.isArray(r.quickTags)) config.quickTags = r.quickTags;
        }
      });
    }
  });

  chrome.storage.onChanged.addListener(() => loadConfig());

  // Inject CSS dùng chung (cách ly bằng tiền tố tkc-)
  const style = document.createElement("style");
  style.textContent = `
    .tkc-btn {
      position: absolute !important;
      right: -46px !important;
      bottom: 8px !important;
      width: 38px !important;
      height: 38px !important;
      border-radius: 9999px !important;
      background: rgba(10, 10, 10, 0.85) !important;
      color: #ffffff !important;
      border: 1.5px solid rgba(255, 255, 255, 0.28) !important;
      backdrop-filter: blur(8px) !important;
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.65) !important;
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      cursor: pointer !important;
      z-index: 9999 !important;
      padding: 0 !important;
      margin: 0 !important;
      user-select: none !important;
      touch-action: none !important;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
      font-size: 15px !important;
      font-weight: 700 !important;
      transition: transform 0.14s ease, background 0.14s ease, border-color 0.14s ease !important;
    }
    .tkc-btn.tkc-inside {
      right: 10px !important;
      bottom: 10px !important;
    }
    .tkc-btn.tkc-tiktok-bar {
      position: relative !important;
      right: auto !important;
      bottom: auto !important;
      margin: 8px auto 0 !important;
      width: 44px !important;
      height: 44px !important;
      z-index: 2147483640 !important;
      flex-shrink: 0 !important;
    }
    .tkc-btn.tkc-top-right {
      top: 12px !important;
      right: 12px !important;
      bottom: auto !important;
      z-index: 2147483640 !important;
    }
    .tkc-btn:hover {
      transform: scale(1.08) !important;
      background: rgba(24, 24, 27, 0.95) !important;
      border-color: rgba(255, 255, 255, 0.65) !important;
    }
    .tkc-btn.tkc-saved {
      background: rgba(16, 185, 129, 0.95) !important;
      border-color: #6ee7b7 !important;
      color: #000 !important;
    }
    .tkc-toast {
      position: fixed;
      top: 20px;
      left: 50%;
      transform: translateX(-50%);
      background: #0a0a0a;
      color: #fff;
      border: 1px solid #10b981;
      border-radius: 12px;
      padding: 10px 18px;
      font-size: 13px;
      font-weight: 600;
      z-index: 2147483647;
      box-shadow: 0 12px 36px rgba(0, 0, 0, 0.75);
      display: none;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .tkc-radial-overlay {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.55);
      backdrop-filter: blur(3px);
      z-index: 2147483646;
      display: none;
      pointer-events: none;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .tkc-radial-center {
      position: absolute;
      width: 0;
      height: 0;
    }
    .tkc-radial-dot {
      position: absolute;
      width: 44px;
      height: 44px;
      transform: translate(-50%, -50%);
      border-radius: 9999px;
      border: 2px dashed rgba(255, 255, 255, 0.35);
      background: rgba(0, 0, 0, 0.5);
    }
    .tkc-radial-pill {
      position: absolute;
      transform: translate(-50%, -50%);
      padding: 7px 13px;
      border-radius: 9999px;
      font-size: 12px;
      font-weight: 700;
      white-space: nowrap;
      background: rgba(15, 15, 18, 0.96);
      color: #f5f5f5;
      border: 1px solid rgba(255, 255, 255, 0.22);
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.55);
      transition: transform 0.1s, background 0.1s, color 0.1s, border-color 0.1s;
    }
    .tkc-radial-pill.outer {
      padding: 6px 11px;
      font-size: 11px;
      background: rgba(24, 24, 30, 0.94);
      border-color: rgba(147, 197, 253, 0.32);
    }
    .tkc-radial-pill.active {
      background: #ffffff;
      color: #000000;
      border-color: #ffffff;
      transform: translate(-50%, -50%) scale(1.22);
    }
    .tkc-popover {
      position: fixed;
      width: 280px;
      max-height: 360px;
      background: rgba(12, 12, 14, 0.98);
      color: #fff;
      border: 1px solid rgba(255, 255, 255, 0.18);
      border-radius: 16px;
      padding: 12px;
      z-index: 2147483647;
      box-shadow: 0 18px 50px rgba(0, 0, 0, 0.8);
      backdrop-filter: blur(12px);
      display: none;
      flex-direction: column;
      gap: 10px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .tkc-popover-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 12px;
      font-weight: 700;
      color: #e5e5e5;
    }
    .tkc-popover-close {
      background: transparent;
      border: none;
      color: #a3a3a3;
      cursor: pointer;
      font-size: 16px;
      line-height: 1;
      padding: 2px 6px;
    }
    .tkc-popover-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
      overflow-y: auto;
      max-height: 240px;
    }
    .tkc-group-row {
      display: flex;
      align-items: flex-start;
      gap: 6px;
    }
    .tkc-group-letter {
      width: 20px;
      height: 20px;
      margin-top: 2px;
      flex-shrink: 0;
      border-radius: 6px;
      background: rgba(255, 255, 255, 0.1);
      border: 1px solid rgba(255, 255, 255, 0.15);
      color: #e5e5e5;
      font-size: 10px;
      font-weight: 700;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .tkc-group-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
      flex: 1;
    }
    .tkc-top5-box {
      padding-bottom: 8px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.1);
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .tkc-top5-label {
      font-size: 10px;
      font-weight: 700;
      color: #fbbf24;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .tkc-tag-chip {
      padding: 5px 10px;
      border-radius: 9999px;
      background: #1f1f23;
      border: 1px solid rgba(255, 255, 255, 0.12);
      color: #f5f5f5;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      transition: background 0.12s, color 0.12s;
    }
    .tkc-tag-chip:hover {
      border-color: rgba(255, 255, 255, 0.45);
      background: #27272a;
    }
    .tkc-tag-chip.selected {
      background: #ffffff;
      color: #000000;
      border-color: #ffffff;
    }
    .tkc-tag-count {
      font-size: 10px;
      opacity: 0.65;
    }
    .tkc-input-row {
      display: flex;
      gap: 6px;
    }
    .tkc-input {
      flex: 1;
      padding: 7px 10px;
      border-radius: 9px;
      border: 1px solid rgba(255, 255, 255, 0.16);
      background: #18181b;
      color: #fff;
      font-size: 12px;
      outline: none;
    }
    .tkc-input:focus { border-color: #3b82f6; }
    .tkc-submit {
      padding: 7px 11px;
      border-radius: 9px;
      border: none;
      background: #2563eb;
      color: #fff;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .tkc-modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.72);
      backdrop-filter: blur(4px);
      z-index: 2147483647;
      display: none;
      align-items: center;
      justify-content: center;
      padding: 16px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .tkc-modal {
      width: 100%;
      max-width: 340px;
      background: #0d0d0f;
      color: #fff;
      border: 1px solid rgba(255, 255, 255, 0.16);
      border-radius: 18px;
      padding: 18px;
      box-shadow: 0 20px 60px rgba(0, 0, 0, 0.85);
    }
    .tkc-modal h3 { font-size: 15px; font-weight: 700; margin: 0 0 4px; }
    .tkc-modal p { font-size: 11px; color: #a3a3a3; margin: 0 0 12px; }
    .tkc-modal label { display: block; font-size: 11px; color: #a3a3a3; margin: 8px 0 4px; font-weight: 600; }
    .tkc-modal input {
      width: 100%;
      padding: 9px 11px;
      border-radius: 10px;
      border: 1px solid rgba(255, 255, 255, 0.15);
      background: #18181b;
      color: #fff;
      font-size: 12px;
      box-sizing: border-box;
      outline: none;
    }
    .tkc-modal input:focus { border-color: #3b82f6; }
    .tkc-modal-err { color: #f87171; font-size: 11px; margin-top: 8px; display: none; }
    .tkc-modal-btns { display: flex; gap: 8px; margin-top: 14px; }
    .tkc-modal-btns button {
      flex: 1;
      padding: 9px;
      border-radius: 10px;
      border: none;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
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
    toastTimer = setTimeout(() => {
      toastEl.style.display = "none";
    }, 3200);
  }

  // Inline Login Modal (khi chưa cấu hình Server / chưa đăng nhập Admin)
  const loginBackdrop = document.createElement("div");
  loginBackdrop.className = "tkc-modal-backdrop";
  loginBackdrop.innerHTML = `
    <div class="tkc-modal">
      <h3>Đăng nhập Admin TikTokMedia</h3>
      <p>Nhập IP/Domain server và tài khoản Admin trước khi lưu video/ảnh.</p>
      <form id="tkc-inline-login">
        <label>IP / Domain Server</label>
        <input id="tkc-srv" type="text" placeholder="http://192.168.1.10:6789" required />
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
    loginBackdrop.querySelector("#tkc-login-err").style.display = "none";
    loginBackdrop.style.display = "flex";
  }

  loginBackdrop.addEventListener("click", (e) => {
    if (e.target === loginBackdrop) loginBackdrop.style.display = "none";
  });
  loginBackdrop.querySelector("#tkc-cancel").addEventListener("click", () => {
    loginBackdrop.style.display = "none";
  });
  loginBackdrop.querySelector("#tkc-inline-login").addEventListener("submit", (e) => {
    e.preventDefault();
    const errEl = loginBackdrop.querySelector("#tkc-login-err");
    const okBtn = loginBackdrop.querySelector("#tkc-ok");
    errEl.style.display = "none";
    okBtn.disabled = true;
    okBtn.textContent = "Đang kết nối...";

    chrome.runtime.sendMessage(
      {
        type: "LOGIN",
        serverUrl: loginBackdrop.querySelector("#tkc-srv").value,
        identifier: loginBackdrop.querySelector("#tkc-user").value,
        password: loginBackdrop.querySelector("#tkc-pass").value,
      },
      (res) => {
        okBtn.disabled = false;
        okBtn.textContent = "Đăng nhập";
        if (!res || !res.ok) {
          errEl.textContent = res?.error || "Đăng nhập thất bại";
          errEl.style.display = "block";
          return;
        }
        config = {
          serverUrl: res.serverUrl,
          token: res.token,
          user: res.user,
          tags: res.tags || [],
          quickTags: res.quickTags || [],
        };
        loginBackdrop.querySelector("#tkc-pass").value = "";
        loginBackdrop.style.display = "none";
        showToast(`✓ Đã kết nối server (${res.user.username})`);
        if (afterLoginCallback) {
          const fn = afterLoginCallback;
          afterLoginCallback = null;
          fn();
        }
      }
    );
  });

  // Radial Tag Wheel Overlay (Bấm giữ + kéo thả)
  const radialOverlay = document.createElement("div");
  radialOverlay.className = "tkc-radial-overlay";
  const radialCenter = document.createElement("div");
  radialCenter.className = "tkc-radial-center";
  radialOverlay.appendChild(radialCenter);
  document.body.appendChild(radialOverlay);

  const INNER_COUNT = 8;
  const INNER_RADIUS = 88;
  const OUTER_RADIUS = 176;
  let radialPills = [];
  let holdState = null; // { btn, getMedia, holdTimer, isHolding, centerX, centerY, selectedIndex }

  function openRadialWheel(clientX, clientY) {
    const tags = getRadialTags();
    if (tags.length === 0) return false;

    const innerTags = tags.slice(0, INNER_COUNT);
    const outerTags = tags.slice(INNER_COUNT, 23);
    const hasOuter = outerTags.length > 0;
    const maxR = hasOuter ? OUTER_RADIUS : INNER_RADIUS;

    const padX = Math.min(maxR + 60, Math.floor(window.innerWidth / 2) - 10);
    const padY = Math.min(maxR + 36, Math.floor(window.innerHeight / 2) - 10);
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

    placeRing(innerTags, INNER_RADIUS, false);
    if (hasOuter) {
      placeRing(outerTags, OUTER_RADIUS, true);
    }

    holdState.centerX = cx;
    holdState.centerY = cy;
    radialOverlay.style.display = "block";
    return true;
  }

  // Click Popover (Bấm nhẹ để hiển thị toàn bộ tag & chọn nhiều tag)
  const popover = document.createElement("div");
  popover.className = "tkc-popover";
  popover.innerHTML = `
    <div class="tkc-popover-head">
      <span class="tkc-popover-title">Chọn nhiều tag (ưu tiên nhiều video)</span>
      <button type="button" class="tkc-popover-close">&times;</button>
    </div>
    <div class="tkc-popover-list"></div>
    <form class="tkc-input-row">
      <input class="tkc-input" type="text" placeholder="Thêm tag mới (cách nhau bằng dấu phẩy)..." />
      <button class="tkc-submit" type="submit">Lưu</button>
    </form>
  `;
  document.body.appendChild(popover);

  let activePopoverTarget = null; // { btn, getMedia }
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
    if (Array.isArray(target.batchImages) && target.batchImages.length > 0) {
      saveBatchImagesToServer(target.batchImages, finalTags);
    } else {
      saveMediaToServer(target.btn, target.getMedia(), finalTags);
    }
  });

  document.addEventListener("pointerdown", (e) => {
    if (popover.style.display === "flex" && !popover.contains(e.target) && !e.target.closest(".tkc-btn")) {
      closePopover();
    }
  });

  function openTagPopover(btn, getMedia, batchImages) {
    activePopoverTarget = { btn, getMedia, batchImages: Array.isArray(batchImages) ? batchImages : null };
    selectedPopoverTags = new Set();

    const defaultSiteTag = getDefaultSiteTag(
      batchImages ? window.location.href : getMedia()?.sourceUrl
    );
    if (defaultSiteTag) {
      selectedPopoverTags.add(defaultSiteTag);
    }
    updatePopoverSaveBtn();

    const listEl = popover.querySelector(".tkc-popover-list");
    listEl.innerHTML = "";
    const allTags = getTopVideoTags(config.tags.length || 9999);
    popover.querySelector(".tkc-popover-title").textContent = batchImages
      ? `Lưu ${batchImages.length} ảnh · Chọn tag${defaultSiteTag ? ` (+${defaultSiteTag})` : ""}`
      : `Chọn tag (${allTags.length})${defaultSiteTag ? ` · +${defaultSiteTag}` : ""}`;

    const makeChip = (t) => {
      const chip = document.createElement("button");
      chip.type = "button";
      const isInitSelected = Array.from(selectedPopoverTags).some(
        (s) => s.toLowerCase() === t.name.toLowerCase()
      );
      chip.className = isInitSelected ? "tkc-tag-chip selected" : "tkc-tag-chip";
      chip.innerHTML = `<span>#${t.name}</span><span class="tkc-tag-count">${t.videoCount ?? t.count ?? 0}</span>`;
      chip.addEventListener("click", () => {
        const existingKey = Array.from(selectedPopoverTags).find(
          (s) => s.toLowerCase() === t.name.toLowerCase()
        );
        if (existingKey) {
          selectedPopoverTags.delete(existingKey);
        } else {
          selectedPopoverTags.add(t.name);
        }
        // Đồng bộ trạng thái selected cho cả nút trùng ở Top 5 & A-Z
        listEl.querySelectorAll(".tkc-tag-chip").forEach((el) => {
          const elName = el.dataset.tagName || "";
          const active = Array.from(selectedPopoverTags).some(
            (s) => s.toLowerCase() === elName.toLowerCase()
          );
          el.classList.toggle("selected", active);
        });
        updatePopoverSaveBtn();
      });
      chip.dataset.tagName = t.name;
      return chip;
    };

    if (allTags.length === 0) {
      listEl.innerHTML = `<span style="font-size:11px;color:#737373;">Chưa có tag nào trên server. Nhập tag mới bên dưới.</span>`;
    } else {
      // 1. Top 5 tag nhiều video nhất
      const top5Box = document.createElement("div");
      top5Box.className = "tkc-top5-box";
      top5Box.innerHTML = `<div class="tkc-top5-label">🔥 Top 5 nhiều nhất</div>`;
      const top5Chips = document.createElement("div");
      top5Chips.className = "tkc-group-chips";
      allTags.slice(0, 5).forEach((t) => top5Chips.appendChild(makeChip(t)));
      top5Box.appendChild(top5Chips);
      listEl.appendChild(top5Box);

      // 2. Toàn bộ tag sắp xếp A -> Z, xuống dòng theo từng chữ cái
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

    const popW = 296;
    const popH = 360;
    if (btn) {
      const rect = btn.getBoundingClientRect();
      const left = Math.max(12, Math.min(window.innerWidth - popW - 12, rect.right - popW));
      const top = rect.top > popH + 16 ? rect.top - popH - 8 : Math.min(window.innerHeight - popH - 12, rect.bottom + 8);
      popover.style.left = `${left}px`;
      popover.style.top = `${Math.max(12, top)}px`;
    } else {
      popover.style.left = `${Math.max(12, window.innerWidth - popW - 20)}px`;
      popover.style.top = "20px";
    }
    popover.style.display = "flex";
  }

  // Thu thập toàn bộ ảnh chất lượng cao đang hiển thị trên trang hiện tại (dùng cho trang bị chặn mạng server)
  function collectPageImages() {
    const urls = [];
    const seen = new Set();
    const imgs = document.querySelectorAll("img");
    imgs.forEach((img) => {
      const candidates = [
        img.getAttribute("data-original"),
        img.getAttribute("data-highres"),
        img.getAttribute("data-lazy-src"),
        img.getAttribute("data-src"),
        img.currentSrc,
        img.src,
      ].filter(Boolean);

      const parentA = img.closest("a[href]");
      const aHref = parentA?.getAttribute("href") || "";
      if (/\.(?:jpe?g|png|webp|gif)(?:\?.*)?$/i.test(aHref)) {
        candidates.unshift(aHref);
      }

      let raw = candidates.find((u) => !u.startsWith("data:"));
      if (!raw) return;

      let absUrl = "";
      try {
        absUrl = new URL(raw, window.location.href).href;
      } catch {
        return;
      }
      if (!/^https?:\/\//i.test(absUrl)) return;

      const lower = absUrl.toLowerCase();
      if (
        lower.endsWith(".svg") ||
        lower.includes("favicon") ||
        lower.includes("avatar") ||
        lower.includes("logo") ||
        lower.includes("emoji") ||
        lower.includes("icon") ||
        lower.includes("banner") ||
        lower.includes("ads")
      ) {
        return;
      }

      // Nếu ảnh đã tải xong mà quá nhỏ thì bỏ qua (icon/thumb rác)
      if (img.complete && img.naturalWidth > 0 && (img.naturalWidth < 260 || img.naturalHeight < 200)) {
        return;
      }

      if (!seen.has(absUrl)) {
        seen.add(absUrl);
        urls.push(absUrl);
      }
    });
    return urls;
  }

  // Lưu hàng loạt ảnh từ trang đang mở về server
  async function saveBatchImagesToServer(imageUrls, tags) {
    const siteTag = getDefaultSiteTag(window.location.href);
    const mergedTags = [...(tags || [])];
    if (siteTag && !mergedTags.some((t) => t.toLowerCase() === siteTag.toLowerCase())) {
      mergedTags.push(siteTag);
    }

    let okCount = 0;
    const total = imageUrls.length;
    showToast(`Đang lưu 0/${total} ảnh...`);

    for (let i = 0; i < total; i++) {
      const imgUrl = imageUrls[i];
      const res = await new Promise((resolve) => {
        chrome.runtime.sendMessage(
          {
            type: "SAVE_MEDIA",
            payload: {
              type: "IMAGE",
              sourceType: "DIRECT_LINK",
              sourceUrl: window.location.href,
              mediaUrl: imgUrl,
              thumbnailUrl: imgUrl,
              title: document.title,
              storageMode: "DIRECT_LINK",
              tags: mergedTags,
            },
          },
          resolve
        );
      });
      if (res?.requireAuth) {
        openLoginModal(() => saveBatchImagesToServer(imageUrls.slice(i), mergedTags));
        return;
      }
      if (res?.ok) okCount++;
      if ((i + 1) % 3 === 0 || i + 1 === total) {
        showToast(`Đang lưu ${i + 1}/${total} ảnh (${okCount} thành công)...`);
      }
    }

    showToast(`✓ Đã lưu ${okCount}/${total} ảnh (${mergedTags.map((t) => "#" + t).join(" ")})`, okCount === 0);
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === "SAVE_ALL_PAGE_IMAGES") {
      if (isOwnServerPage()) {
        sendResponse({ ok: false, error: "Không quét trên chính trang TikTokMedia" });
        return;
      }
      const images = collectPageImages();
      if (images.length === 0) {
        sendResponse({ ok: false, error: "Không tìm thấy ảnh chất lượng cao nào trên trang này" });
        return;
      }
      openTagPopover(null, null, images);
      sendResponse({ ok: true, count: images.length });
    }
  });

  // Gửi lệnh lưu media về server qua background.js
  function saveMediaToServer(btn, media, tags) {
    if (!media || !media.sourceUrl) {
      showToast("Không tìm thấy đường dẫn bài viết/video", true);
      return;
    }

    // Tự động gắn kèm tag tên nền tảng / website (vd: TikTok, X, Pornhub...)
    const siteTag = getDefaultSiteTag(media.sourceUrl);
    const mergedTags = [...(tags || [])];
    if (siteTag && !mergedTags.some((t) => t.toLowerCase() === siteTag.toLowerCase())) {
      mergedTags.push(siteTag);
    }

    const prevText = btn.textContent;
    btn.textContent = "…";

    chrome.runtime.sendMessage(
      {
        type: "SAVE_MEDIA",
        payload: {
          ...(media.type ? { type: media.type } : {}),
          sourceType: media.sourceType,
          sourceUrl: media.sourceUrl,
          mediaUrl: media.mediaUrl || "",
          thumbnailUrl: media.thumbnailUrl || null,
          title: media.title || document.title,
          storageMode: "DIRECT_LINK",
          tags: mergedTags,
        },
      },
      (res) => {
        if (!res || !res.ok) {
          btn.textContent = prevText;
          if (res?.requireAuth) {
            openLoginModal(() => saveMediaToServer(btn, media, mergedTags));
            return;
          }
          showToast(`Lỗi: ${res?.error || "Không thể lưu"}`, true);
          return;
        }

        btn.textContent = "✓";
        btn.classList.add("tkc-saved");
        const savedCount = res.count && res.count > 1 ? `${res.count} media ` : "";
        showToast(`✓ Đã lưu ${savedCount}với tag ${mergedTags.map((t) => "#" + t).join(", ")}`);
        setTimeout(() => {
          btn.textContent = "⚡";
          btn.classList.remove("tkc-saved");
        }, 2500);
      }
    );
  }

  // Chặn tuyệt đối click lọt xuống bài viết / thẻ <a> phía dưới (X & Pornhub)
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

  // Gắn sự kiện bấm giữ (vòng tag) & bấm nhẹ (chọn tag) cho từng nút tròn
  function createCircularButton(getMedia) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tkc-btn";
    btn.title = "Giữ & kéo để chọn vòng tag | Bấm nhẹ để mở danh sách tag";
    btn.textContent = "⚡";

    const stopAll = (e) => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
    };

    ["click", "mousedown", "mouseup", "touchstart", "touchend", "contextmenu"].forEach((evt) => {
      btn.addEventListener(evt, stopAll);
    });

    btn.addEventListener("pointerdown", (e) => {
      stopAll(e);
      suppressClickUntil = Date.now() + 600;
      try {
        btn.setPointerCapture(e.pointerId);
      } catch {}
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
            if (navigator.vibrate) try { navigator.vibrate(20); } catch {}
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
      if (d < minD) {
        minD = d;
        closest = idx;
      }
    });

    if (holdState.selectedIndex !== closest) {
      if (holdState.selectedIndex !== null) {
        radialPills[holdState.selectedIndex]?.pill.classList.remove("active");
      }
      holdState.selectedIndex = closest;
      radialPills[closest]?.pill.classList.add("active");
      if (navigator.vibrate) try { navigator.vibrate(8); } catch {}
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
    try {
      st.btn.releasePointerCapture(st.pointerId);
    } catch {}

    if (st.isHolding) {
      radialOverlay.style.display = "none";
      if (st.selectedIndex !== null && radialPills[st.selectedIndex]) {
        saveMediaToServer(st.btn, st.getMedia(), [radialPills[st.selectedIndex].tag]);
      }
    } else {
      // Bấm nhẹ -> mở danh sách tag chọn nhanh
      openTagPopover(st.btn, st.getMedia);
    }
  });

  // Đảm bảo container có position: relative và đặt nút tròn dịch ra ngoài bên phải video/bài viết
  function attachButtonToContainer(container, getMedia) {
    if (!container || container.dataset.tkcAttached === "1") return;

    // Nếu container bị overflow:hidden thì ưu tiên leo lên 1 cấp cha không bị cắt để nút nằm ngoài không bị che
    let host = container;
    const cStyle = window.getComputedStyle(host);
    if ((cStyle.overflow === "hidden" || cStyle.overflowX === "hidden") && host.parentElement) {
      const pStyle = window.getComputedStyle(host.parentElement);
      if (pStyle.overflow !== "hidden" && pStyle.overflowX !== "hidden") {
        host = host.parentElement;
      }
    }
    if (host.dataset.tkcAttached === "1") return;

    const hostStyle = window.getComputedStyle(host);
    if (hostStyle.position === "static") {
      host.style.position = "relative";
    }
    host.dataset.tkcAttached = "1";
    container.dataset.tkcAttached = "1";

    const btn = createCircularButton(getMedia);
    const rect = host.getBoundingClientRect();
    const isClipped = hostStyle.overflow === "hidden" || hostStyle.overflowX === "hidden";
    const hasSpaceRight = window.innerWidth - rect.right >= 48;
    // Nếu bị overflow:hidden hoặc sát mép phải màn hình thì tự động lùi vào trong để không bị khuất
    if (isClipped || !hasSpaceRight) {
      btn.classList.add("tkc-inside");
    }
    host.appendChild(btn);
  }

  // Quét bài viết có ảnh/video trên X (Twitter)
  function scanTwitter() {
    const articles = document.querySelectorAll('article[data-testid="tweet"]');
    articles.forEach((article) => {
      const hasVideo = Boolean(article.querySelector('video, [data-testid="videoPlayer"]'));
      const hasPhoto = Boolean(article.querySelector('img[src*="pbs.twimg.com/media"]'));
      if (!hasVideo && !hasPhoto) return;

      attachButtonToContainer(article, () => {
        const statusLink = article.querySelector('a[href*="/status/"]');
        let sourceUrl = window.location.href;
        if (statusLink && statusLink.getAttribute("href")) {
          try {
            sourceUrl = new URL(statusLink.getAttribute("href"), "https://x.com").toString();
          } catch {}
        }
        const textEl = article.querySelector('[data-testid="tweetText"]');
        const title = (textEl?.innerText || document.title || "").slice(0, 140).trim();
        return {
          sourceType: "X_TWITTER",
          sourceUrl,
          title,
        };
      });
    });
  }

  // Quét video player & danh sách video trên Pornhub
  function scanPornhub() {
    // 1. Trang xem video chi tiết
    if (window.location.pathname.includes("/view_video.php")) {
      const playerBox =
        document.querySelector("#player") ||
        document.querySelector(".video-wrapper") ||
        document.querySelector("#vpContentContainer");
      if (playerBox) {
        attachButtonToContainer(playerBox, () => {
          const title =
            document.querySelector("h1.title, .title-container h1")?.textContent?.trim() ||
            document.title;
          return {
            sourceType: "DIRECT_LINK",
            sourceUrl: window.location.href,
            title,
          };
        });
      }
    }

    // 2. Các thẻ video trên trang danh sách / tìm kiếm / đề xuất
    const cards = document.querySelectorAll("li.pcVideoListItem, .videoBox");
    cards.forEach((card) => {
      const linkEl = card.querySelector('a[href*="/view_video.php?viewkey="]');
      if (!linkEl) return;
      const thumbWrap = card.querySelector(".phimage, .img, .wrap") || card;
      attachButtonToContainer(thumbWrap, () => {
        const href = linkEl.getAttribute("href");
        const sourceUrl = new URL(href, window.location.origin).toString();
        const title =
          linkEl.getAttribute("title") ||
          card.querySelector(".title a")?.textContent?.trim() ||
          "Pornhub Video";
        const img = card.querySelector("img");
        const thumbnailUrl = img?.getAttribute("data-src") || img?.getAttribute("src") || null;
        return {
          sourceType: "DIRECT_LINK",
          sourceUrl,
          thumbnailUrl,
          title,
        };
      });
    });
  }

  // Quét video, iframe player và hình ảnh lớn trên mọi trang web khác
  function scanGenericWeb() {
    // 1. Thẻ <video> hiển thị rõ ràng
    const videos = document.querySelectorAll("video");
    videos.forEach((v) => {
      const rect = v.getBoundingClientRect();
      if (rect.width < 160 || rect.height < 100) return;
      const container = v.closest("[data-player], .player, .video-wrapper, .video-container") || v.parentElement;
      if (!container) return;

      attachButtonToContainer(container, () => {
        let src = v.currentSrc || v.src || v.querySelector("source")?.src || "";
        if (src.startsWith("blob:")) src = "";
        return {
          type: "VIDEO",
          sourceType: "DIRECT_LINK",
          sourceUrl: window.location.href,
          mediaUrl: src,
          thumbnailUrl: v.poster || null,
          title: document.title,
        };
      });
    });

    // 2. Iframe nhúng video player (vd: hentaiz, embed player...)
    const iframes = document.querySelectorAll("iframe");
    iframes.forEach((iframe) => {
      const src = (iframe.getAttribute("src") || "").toLowerCase();
      if (!src || src.startsWith("about:") || src.startsWith("javascript:")) return;
      if (!/(player|embed|watch|video|stream|haiten|m3u8|vimeo|dailymotion)/i.test(src)) return;
      const rect = iframe.getBoundingClientRect();
      if (rect.width < 260 || rect.height < 160) return;
      const container = iframe.parentElement;
      if (!container) return;

      attachButtonToContainer(container, () => ({
        type: "VIDEO",
        sourceType: "DIRECT_LINK",
        sourceUrl: window.location.href,
        mediaUrl: "",
        title: document.title,
      }));
    });

    // 3. Ảnh chất lượng cao (loại trừ icon, logo, avatar, svg, base64)
    const imgs = document.querySelectorAll("img");
    imgs.forEach((img) => {
      const imgSrc = img.currentSrc || img.src || "";
      if (!imgSrc || !/^https?:\/\//i.test(imgSrc)) return;
      const lower = imgSrc.toLowerCase();
      if (
        lower.endsWith(".svg") ||
        lower.includes("favicon") ||
        lower.includes("avatar") ||
        lower.includes("logo") ||
        lower.includes("emoji") ||
        lower.includes("icon")
      ) {
        return;
      }

      const natW = img.naturalWidth || 0;
      const natH = img.naturalHeight || 0;
      const rect = img.getBoundingClientRect();
      if ((natW < 300 || natH < 220) || (rect.width < 160 || rect.height < 120)) return;

      const parentLink = img.closest("a[href]");
      const container = img.parentElement;
      if (!container || container.dataset.tkcAttached === "1") return;
      // Không đè lên thẻ đã có video bên trong
      if (container.querySelector("video")) return;

      attachButtonToContainer(container, () => {
        let sourceUrl = window.location.href;
        if (parentLink && parentLink.getAttribute("href")) {
          try {
            const u = new URL(parentLink.getAttribute("href"), window.location.href);
            if (u.protocol === "http:" || u.protocol === "https:") {
              sourceUrl = u.href;
            }
          } catch {}
        }
        return {
          type: "IMAGE",
          sourceType: "DIRECT_LINK",
          sourceUrl,
          mediaUrl: imgSrc,
          thumbnailUrl: imgSrc,
          title: img.alt?.trim() || document.title,
        };
      });
    });
  }

  // Quét video & slideshow trên TikTok (For You, Following, Trang chi tiết, Profile)
  function extractTikTokUrlFromElement(container) {
    if (/\/(?:video|photo)\/\d+/.test(window.location.pathname)) {
      return window.location.href;
    }
    const directLink = container.querySelector('a[href*="/video/"], a[href*="/photo/"]');
    if (directLink?.getAttribute("href")) {
      try {
        return new URL(directLink.getAttribute("href"), "https://www.tiktok.com").toString();
      } catch {}
    }
    // Lấy videoId từ id của wrapper player (vd: xgwrapper-0-7412345678901234567) + link tác giả /@username
    const wrapperWithId =
      container.querySelector('[id^="xgwrapper-"]') ||
      container.closest('[id^="xgwrapper-"]') ||
      container;
    const idMatch = (wrapperWithId.id || "").match(/(\d{15,22})/);
    const authorLink = container.querySelector('a[href^="/@"], a[href*="tiktok.com/@"]');
    if (idMatch && authorLink?.getAttribute("href")) {
      const userMatch = authorLink.getAttribute("href").match(/@[a-zA-Z0-9._]+/);
      if (userMatch) {
        return `https://www.tiktok.com/${userMatch[0]}/video/${idMatch[1]}`;
      }
    }
    if (idMatch) {
      return `https://www.tiktok.com/@tiktok/video/${idMatch[1]}`;
    }
    return window.location.href;
  }

  function scanTikTok() {
    // 1. Feed For You / Following / Trang xem chi tiết
    const feedItems = document.querySelectorAll(
      'article, [data-e2e="recommend-list-item-container"], [data-e2e="browse-video"], [data-e2e="detail-video"]'
    );
    feedItems.forEach((item) => {
      if (item.dataset.tkcAttached === "1") return;
      const video = item.querySelector("video");
      if (!video) return;
      const rect = video.getBoundingClientRect();
      if (rect.width < 140 || rect.height < 140) return;

      const getMedia = () => {
        const sourceUrl = extractTikTokUrlFromElement(item);
        const desc =
          item.querySelector('[data-e2e="video-desc"], [data-e2e="browse-video-desc"]')?.textContent?.trim() ||
          document.title;
        return {
          sourceType: "TIKTOK",
          sourceUrl,
          mediaUrl: "",
          title: desc.slice(0, 140),
        };
      };

      // Ưu tiên chèn thẳng vào cột nút hành động bên phải của TikTok (dưới nút Share/Like) để không bao giờ bị che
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

      // Dự phòng: đặt ở góc trên bên phải của item (tránh cụm nút ở góc dưới phải) với z-index cao nhất
      const hostStyle = window.getComputedStyle(item);
      if (hostStyle.position === "static") item.style.position = "relative";
      item.dataset.tkcAttached = "1";
      const btn = createCircularButton(getMedia);
      btn.classList.add("tkc-top-right");
      item.appendChild(btn);
    });

    // 2. Lưới video trên trang Profile / Tìm kiếm / Khám phá
    const gridCards = document.querySelectorAll(
      '[data-e2e="user-post-item"], [data-e2e="search_top-item"], [data-e2e="explore-item"]'
    );
    gridCards.forEach((card) => {
      if (card.dataset.tkcAttached === "1") return;
      const link = card.querySelector('a[href*="/video/"], a[href*="/photo/"]');
      if (!link?.getAttribute("href")) return;
      const cStyle = window.getComputedStyle(card);
      if (cStyle.position === "static") card.style.position = "relative";
      card.dataset.tkcAttached = "1";
      const btn = createCircularButton(() => {
        const sourceUrl = new URL(link.getAttribute("href"), "https://www.tiktok.com").toString();
        const img = card.querySelector("img");
        return {
          sourceType: "TIKTOK",
          sourceUrl,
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

  // Cầu nối hỗ trợ trang Admin tự lấy HTML qua trình duyệt Chrome khi server bị nhà mạng chặn SNI/Cloudflare
  window.addEventListener("message", (event) => {
    if (event.source !== window || !event.data || event.data.type !== "TKC_FETCH_HTML_REQ") return;
    const isLocalAdmin =
      window.location.pathname.startsWith("/admin") &&
      /^(localhost|127\.|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(window.location.hostname);
    if (!isOwnServerPage() && !isLocalAdmin) return;
    const { reqId, url } = event.data;
    chrome.runtime.sendMessage({ type: "FETCH_URL_HTML", url }, (res) => {
      window.postMessage(
        {
          type: "TKC_FETCH_HTML_RES",
          reqId,
          ok: Boolean(res?.ok),
          html: res?.html || "",
          error: res?.error || chrome.runtime.lastError?.message || "Không thể tải trang qua Extension",
        },
        window.location.origin
      );
    });
  });

  scanPage();
  let scanTimer = null;
  const observer = new MutationObserver(() => {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(scanPage, 400);
  });
  observer.observe(document.body, { childList: true, subtree: true });
})();
