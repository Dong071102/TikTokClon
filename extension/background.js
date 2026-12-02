function normalizeServerUrl(raw) {
  let u = String(raw || "").trim().replace(/\/+$/, "");
  if (!u) return "";
  if (!/^https?:\/\//i.test(u)) {
    u = "http://" + u;
  }
  return u;
}

async function getStoredConfig() {
  const data = await chrome.storage.local.get(["serverUrl", "token", "user", "tags", "quickTags"]);
  return {
    serverUrl: data.serverUrl || "",
    token: data.token || "",
    user: data.user || null,
    tags: Array.isArray(data.tags) ? data.tags : [],
    quickTags: Array.isArray(data.quickTags) ? data.quickTags : [],
  };
}

async function fetchTopVideoTags(serverUrl, token) {
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
  };

  const [tagsRes, cfgRes] = await Promise.all([
    fetch(`${serverUrl}/api/tags?prioritizeVideo=true`, { headers }),
    fetch(`${serverUrl}/api/admin/extension/config`, { headers }).catch(() => null),
  ]);

  if (tagsRes.status === 401 || tagsRes.status === 403) {
    throw Object.assign(new Error("Phiên đăng nhập đã hết hạn"), { status: tagsRes.status });
  }
  const json = await tagsRes.json();
  if (!tagsRes.ok || !json.success) {
    throw new Error(json.error || "Không thể tải danh sách tag");
  }
  const tags = (json.tags || []).map((t) => ({
    name: t.name,
    slug: t.slug,
    count: t.count || 0,
    videoCount: typeof t.videoCount === "number" ? t.videoCount : t.count || 0,
  }));

  let quickTags = [];
  if (cfgRes && cfgRes.ok) {
    try {
      const cfgJson = await cfgRes.json();
      if (cfgJson.success && Array.isArray(cfgJson.quickTags)) {
        quickTags = cfgJson.quickTags;
      }
    } catch {}
  }

  await chrome.storage.local.set({ tags, quickTags });
  return { tags, quickTags };
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    try {
      if (msg.type === "GET_CONFIG") {
        const cfg = await getStoredConfig();
        sendResponse({ ok: true, ...cfg });
        return;
      }

      if (msg.type === "LOGIN") {
        const serverUrl = normalizeServerUrl(msg.serverUrl);
        const identifier = String(msg.identifier || "").trim();
        const password = String(msg.password || "");

        if (!serverUrl || !identifier || !password) {
          sendResponse({ ok: false, error: "Vui lòng nhập đầy đủ IP/Domain server, tài khoản và mật khẩu Admin." });
          return;
        }

        const res = await fetch(`${serverUrl}/api/auth/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ identifier, password, requireAdmin: true }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.success || !json.token) {
          sendResponse({ ok: false, error: json.error || `Đăng nhập thất bại (HTTP ${res.status})` });
          return;
        }

        await chrome.storage.local.set({
          serverUrl,
          token: json.token,
          user: json.user,
        });

        let tags = [];
        let quickTags = [];
        try {
          const synced = await fetchTopVideoTags(serverUrl, json.token);
          tags = synced.tags;
          quickTags = synced.quickTags;
        } catch {}

        sendResponse({ ok: true, serverUrl, token: json.token, user: json.user, tags, quickTags });
        return;
      }

      if (msg.type === "LOGOUT") {
        await chrome.storage.local.remove(["token", "user", "tags", "quickTags"]);
        sendResponse({ ok: true });
        return;
      }

      if (msg.type === "REFRESH_TAGS") {
        const cfg = await getStoredConfig();
        if (!cfg.serverUrl || !cfg.token) {
          sendResponse({ ok: false, requireAuth: true, error: "Chưa đăng nhập Admin" });
          return;
        }
        const synced = await fetchTopVideoTags(cfg.serverUrl, cfg.token);
        sendResponse({ ok: true, tags: synced.tags, quickTags: synced.quickTags });
        return;
      }

      if (msg.type === "SAVE_MEDIA") {
        const cfg = await getStoredConfig();
        if (!cfg.serverUrl || !cfg.token) {
          sendResponse({ ok: false, requireAuth: true, error: "Vui lòng cấu hình server và đăng nhập Admin trước." });
          return;
        }

        const res = await fetch(`${cfg.serverUrl}/api/admin/media`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${cfg.token}`,
            Accept: "application/json",
          },
          body: JSON.stringify(msg.payload),
        });

        if (res.status === 401 || res.status === 403) {
          await chrome.storage.local.remove(["token", "user"]);
          sendResponse({ ok: false, requireAuth: true, error: "Phiên Admin đã hết hạn, vui lòng đăng nhập lại." });
          return;
        }

        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.success) {
          sendResponse({ ok: false, error: json.error || `Lỗi lưu media (HTTP ${res.status})` });
          return;
        }

        // Làm mới lại thứ tự tag ưu tiên theo số video ở nền
        fetchTopVideoTags(cfg.serverUrl, cfg.token).catch(() => {});
        sendResponse({ ok: true, count: json.count || 1, item: json.item });
        return;
      }

      if (msg.type === "FETCH_URL_HTML") {
        const targetUrl = String(msg.url || "").trim();
        if (!/^https?:\/\//i.test(targetUrl)) {
          sendResponse({ ok: false, error: "URL không hợp lệ" });
          return;
        }
        const res = await fetch(targetUrl, {
          credentials: "include",
          redirect: "follow",
        });
        if (!res.ok) {
          sendResponse({ ok: false, error: `HTTP ${res.status}` });
          return;
        }
        const html = await res.text();
        sendResponse({ ok: true, html, finalUrl: res.url || targetUrl });
        return;
      }

      sendResponse({ ok: false, error: "Unknown message type" });
    } catch (err) {
      if (err && (err.status === 401 || err.status === 403)) {
        await chrome.storage.local.remove(["token", "user"]);
        sendResponse({ ok: false, requireAuth: true, error: err.message });
      } else {
        sendResponse({ ok: false, error: err?.message || "Lỗi kết nối tới server" });
      }
    }
  })();

  return true;
});
