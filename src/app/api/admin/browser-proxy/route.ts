import { NextRequest, NextResponse } from "next/server";
import { getCurrentAdmin } from "@/lib/auth";

// Lưu trữ cookie phiên theo domain cho admin trong bộ nhớ server
const cookieStoreByDomain: Record<string, string> = {};

export async function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, HEAD, OPTIONS",
      "Access-Control-Allow-Headers": "*",
    },
  });
}

export async function GET(request: NextRequest) {
  const admin = await getCurrentAdmin(request);
  if (!admin) {
    return new Response("Unauthorized", { status: 401 });
  }

  const rawUrl = request.nextUrl.searchParams.get("url");
  if (!rawUrl) {
    return new Response("Missing target url", { status: 400 });
  }

  let targetUrl = rawUrl.trim();
  if (!targetUrl.startsWith("http://") && !targetUrl.startsWith("https://")) {
    targetUrl = "https://" + targetUrl;
  }

  try {
    const parsedTarget = new URL(targetUrl);
    if (parsedTarget.origin === request.nextUrl.origin) {
      return new Response("Invalid proxy target", { status: 400 });
    }
    const domain = parsedTarget.hostname;

    // Chuẩn bị headers gửi tới web đích
    const reqHeaders: Record<string, string> = {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
      Accept:
        "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
      "Accept-Language": "vi,en-US;q=0.9,en;q=0.8",
      Referer: parsedTarget.origin + "/",
      Origin: parsedTarget.origin,
    };

    // Forward cookies nếu có trong cookie store (và tự động vượt màn hình xác nhận tuổi cho Pornhub)
    const defaultCookies = domain.includes("pornhub.com") ? "accessAgeDisclaimerPH=1" : "";
    const mergedCookies = [defaultCookies, cookieStoreByDomain[domain]].filter(Boolean).join("; ");
    if (mergedCookies) {
      reqHeaders["Cookie"] = mergedCookies;
    }

    // Range header nếu client yêu cầu stream video
    const range = request.headers.get("range");
    if (range) {
      reqHeaders["Range"] = range;
    }

    const response = await fetch(targetUrl, {
      headers: reqHeaders,
      redirect: "follow",
    });

    // Thu thập set-cookie từ response để duy trì đăng nhập
    const setCookieHeaders = response.headers.getSetCookie
      ? response.headers.getSetCookie()
      : [response.headers.get("set-cookie")].filter(Boolean) as string[];

    if (setCookieHeaders.length > 0) {
      const existingCookies = (cookieStoreByDomain[domain] || "")
        .split(";")
        .map((c) => c.trim())
        .filter(Boolean);
      const cookieMap = new Map<string, string>();
      for (const cookie of existingCookies) {
        const [k, v] = cookie.split("=");
        if (k) cookieMap.set(k.trim(), v ? v.trim() : "");
      }

      for (const sc of setCookieHeaders) {
        const firstPart = sc.split(";")[0];
        if (firstPart) {
          const [k, v] = firstPart.split("=");
          if (k) cookieMap.set(k.trim(), v ? v.trim() : "");
        }
      }

      cookieStoreByDomain[domain] = Array.from(cookieMap.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join("; ");
    }

    const contentType = response.headers.get("content-type") || "";

    // 1. Nếu là HTML, loại bỏ header cấm iframe và tiêm <base> cùng script hỗ trợ bắt media & link click
    if (contentType.includes("text/html")) {
      let html = await response.text();
      const finalUrl = response.url || targetUrl;
      const finalOrigin = new URL(finalUrl).origin;
      const finalBase = new URL(finalUrl).pathname.replace(/\/[^/]*$/, "/");
      const baseHref = finalOrigin + finalBase;

      // Injected script để bắt media và liên lạc với parent Admin iframe
      const injectedScript = `
<script>
(function() {
  var REAL_URL = ${JSON.stringify(finalUrl)};
  var REAL_ORIGIN = ${JSON.stringify(finalOrigin)};
  var capturedStreams = [];

  function checkPotentialMediaUrl(url) {
    if (!url || typeof url !== 'string') return;
    if (
      url.match(/\\.(m3u8|mp4|webm)(\\?|$)/i) ||
      url.includes('video.twimg.com') ||
      url.includes('v.redd.it') ||
      url.includes('/video/') ||
      url.includes('/stream/') ||
      url.includes('pornhub.com') ||
      url.includes('redtube.com')
    ) {
      if (capturedStreams.indexOf(url) === -1) {
        capturedStreams.unshift(url);
        scanMedia();
      }
    }
  }

  // Đồng bộ pathname của iframe với trang web đích để SPA router nhận đúng đường dẫn
  try {
    var u = new URL(REAL_URL);
    window.history.replaceState(null, '', (u.pathname || '/') + (u.search || ''));
  } catch(e) {}

  // Đón đầu và định tuyến lại tất cả các request fetch/ajax tương đối của trang web qua proxy
  var _origFetch = window.fetch;
  window.fetch = function(input, init) {
    try {
      var fetchUrl = typeof input === 'string' ? input : (input && input.url ? input.url : '');
      checkPotentialMediaUrl(fetchUrl);
      if (fetchUrl && (fetchUrl.startsWith('/') || (!fetchUrl.startsWith('http://') && !fetchUrl.startsWith('https://')))) {
        var abs = new URL(fetchUrl, REAL_ORIGIN).toString();
        return _origFetch('/api/admin/browser-proxy?url=' + encodeURIComponent(abs), init);
      }
    } catch(e) {}
    return _origFetch.apply(this, arguments);
  };

  var _origOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function(method, url, async, user, password) {
    try {
      checkPotentialMediaUrl(url);
      if (url && (url.startsWith('/') || (!url.startsWith('http://') && !url.startsWith('https://')))) {
        var abs = new URL(url, REAL_ORIGIN).toString();
        url = '/api/admin/browser-proxy?url=' + encodeURIComponent(abs);
      }
    } catch(e) {}
    return _origOpen.apply(this, arguments);
  };

  // Đồng bộ URL khi trang web SPA thay đổi đường dẫn (pushState / replaceState)
  function notifyUrlChanged() {
    try {
      var curPath = window.location.pathname || '/';
      if (curPath.indexOf('/api/admin/browser-proxy') === 0) return;
      var realCur = REAL_ORIGIN + curPath + (window.location.search || '') + (window.location.hash || '');
      REAL_URL = realCur;
      window.parent.postMessage({
        type: 'BROWSER_URL_CHANGED',
        url: realCur,
        title: document.title
      }, '*');
      setTimeout(scanMedia, 800);
    } catch(e) {}
  }

  var _origPushState = history.pushState;
  history.pushState = function() {
    _origPushState.apply(this, arguments);
    notifyUrlChanged();
  };

  var _origReplaceState = history.replaceState;
  history.replaceState = function() {
    _origReplaceState.apply(this, arguments);
    notifyUrlChanged();
  };

  window.addEventListener('popstate', notifyUrlChanged);

  // Bắt mọi liên kết <a> và điều hướng qua proxy để không bị 404 về localhost hoặc chặn X-Frame-Options
  document.addEventListener('click', function(e) {
    if (e.defaultPrevented) return;
    var target = e.target;
    while (target && target.tagName !== 'A') {
      target = target.parentElement;
    }
    if (target) {
      if (target.getAttribute('target') === '_blank') {
        target.setAttribute('target', '_self');
      }

      var hrefAttr = target.getAttribute('href');
      if (
        hrefAttr &&
        !hrefAttr.startsWith('javascript:') &&
        !hrefAttr.startsWith('#') &&
        !hrefAttr.startsWith('mailto:') &&
        !hrefAttr.startsWith('tel:')
      ) {
        try {
          var nextUrl = new URL(hrefAttr, REAL_URL);
          if (nextUrl.protocol === 'http:' || nextUrl.protocol === 'https:') {
            e.preventDefault();
            e.stopImmediatePropagation();
            window.parent.postMessage({ type: 'BROWSER_NAVIGATE', url: nextUrl.toString() }, '*');
          }
        } catch(err) {}
      }
    }
  }, true);

  // Bắt form submit và điều hướng qua proxy
  document.addEventListener('submit', function(e) {
    var form = e.target;
    if (form) {
      try {
        var actionAttr = form.getAttribute('action') || '';
        var actionUrl = new URL(actionAttr, REAL_URL).toString();
        form.action = '/api/admin/browser-proxy?url=' + encodeURIComponent(actionUrl);
      } catch(err) {}
    }
  }, true);

  // Quét DOM tìm các video, HLS và ảnh chất lượng cao
  function scanMedia() {
    try {
      var found = [];
      var seenUrls = new Set();

      // 1. Thẻ video
      var videos = document.querySelectorAll('video');
      videos.forEach(function(v) {
        var src = v.currentSrc || v.src;
        if (!src) {
          var source = v.querySelector('source');
          if (source) src = source.src;
        }

        // Nếu là blob URL (phổ biến trên Twitter, Reddit, YouTube)
        var sourceStatusUrl = '';
        var closestArticle = v.closest('article, [data-testid="tweet"], .post, .feed-item');
        if (closestArticle) {
          var statusLink = closestArticle.querySelector('a[href*="/status/"], a[href*="/comments/"]');
          if (statusLink && statusLink.getAttribute('href')) {
            try {
              sourceStatusUrl = new URL(statusLink.getAttribute('href'), REAL_URL).toString();
            } catch(e) {}
          }
        }

        // Tìm URL stream thực tế từ network hoặc performance nếu src là blob:
        if (!src || src.startsWith('blob:')) {
          if (capturedStreams.length > 0) {
            src = capturedStreams[0];
          } else {
            try {
              var resources = performance.getEntriesByType('resource');
              for (var i = resources.length - 1; i >= 0; i--) {
                var rName = resources[i].name;
                if (rName.match(/\\.(mp4|m3u8|webm)(\\?|$)/i) || rName.includes('video.twimg.com') || rName.includes('v.redd.it')) {
                  src = rName;
                  break;
                }
              }
            } catch(e) {}
          }
        }

        var candidate = src || sourceStatusUrl;
        if (candidate && !seenUrls.has(candidate)) {
          seenUrls.add(candidate);
          var poster = v.poster || '';
          if (closestArticle && !poster) {
            var posterImg = closestArticle.querySelector('img[src*="twimg.com/media"], img[src*="preview"], img[src*="poster"]');
            if (posterImg) poster = posterImg.src;
          }

          var titleText = '';
          if (closestArticle) {
            titleText = (closestArticle.innerText || '').slice(0, 80).replace(/\\s+/g, ' ').trim();
          }
          if (!titleText) titleText = document.title || 'Video';

          found.push({
            type: 'VIDEO',
            mediaUrl: candidate,
            sourceUrl: sourceStatusUrl || REAL_URL,
            thumbnailUrl: poster ? new URL(poster, REAL_URL).toString() : '',
            title: titleText
          });
        }
      });

      // 2. Tìm trong script (flashvars hoặc m3u8)
      var scripts = document.querySelectorAll('script');
      scripts.forEach(function(s) {
        var text = s.textContent || '';
        var m3u8Matches = text.match(/https?:\\\\?\\\/\\\\?\\\/[^"\'\\s]+\\.m3u8[^"\'\\s]*/g);
        if (m3u8Matches) {
          m3u8Matches.forEach(function(raw) {
            var clean = raw.replace(/\\\\/g, '');
            if (!seenUrls.has(clean)) {
              seenUrls.add(clean);
              found.push({
                type: 'VIDEO',
                mediaUrl: clean,
                title: document.title || 'HLS Stream'
              });
            }
          });
        }
      });

      // 3. Ảnh chất lượng cao (width/height >= 260px, loại trừ icon, avatar, svg)
      var imgs = document.querySelectorAll('img');
      imgs.forEach(function(img) {
        var imgSrc = img.currentSrc || img.src;
        if (!imgSrc || imgSrc.startsWith('data:')) return;

        // Bỏ qua icon, logo nhỏ, favicon, avatar
        var lower = imgSrc.toLowerCase();
        if (
          lower.includes('favicon') ||
          lower.includes('.ico') ||
          lower.endsWith('.svg') ||
          lower.includes('avatar') ||
          lower.includes('emoji') ||
          lower.includes('profile_images')
        ) {
          return;
        }

        var w = img.naturalWidth || img.width || 0;
        var h = img.naturalHeight || img.height || 0;

        if ((w >= 260 || h >= 260) && !seenUrls.has(imgSrc)) {
          seenUrls.add(imgSrc);
          try {
            var fullImgUrl = new URL(imgSrc, REAL_URL).toString();
            found.push({
              type: 'IMAGE',
              mediaUrl: fullImgUrl,
              thumbnailUrl: fullImgUrl,
              title: img.alt || document.title || 'Ảnh'
            });
          } catch(e) {}
        }
      });

      if (found.length > 0) {
        window.parent.postMessage({
          type: 'MEDIA_DETECTED',
          url: REAL_URL,
          title: document.title,
          items: found
        }, '*');
      }
    } catch (err) {
      console.warn('[ProxyScanner] Error scanning:', err);
    }
  }

  // Chạy quét sau khi tải trang và khi DOM thay đổi
  window.addEventListener('load', scanMedia);
  setTimeout(scanMedia, 1000);
  setTimeout(scanMedia, 3000);

  // Quan sát DOM mutations (ví dụ player nạp ajax hoặc infinite scroll)
  var observer = new MutationObserver(function() {
    clearTimeout(window.__scanTimer);
    window.__scanTimer = setTimeout(scanMedia, 800);
  });
  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true });
  }

  // Báo URL thật về cho parent update thanh Address bar
  window.parent.postMessage({
    type: 'BROWSER_URL_CHANGED',
    url: REAL_URL,
    title: document.title
  }, '*');
})();
</script>
`;

      // Loại bỏ meta CSP nếu trang đích nhúng CSP chặn iframe/script
      html = html.replace(/<meta[^>]+http-equiv=["']?content-security-policy["']?[^>]*>/gi, "");

      // Chèn <base> và injectedScript vào <head>
      if (/<head(\s[^>]*)?>/i.test(html)) {
        html = html.replace(
          /<head(\s[^>]*)?>/i,
          `$&<base href="${baseHref}">${injectedScript}`
        );
      } else if (/<html(\s[^>]*)?>/i.test(html)) {
        html = html.replace(
          /<html(\s[^>]*)?>/i,
          `$&<head><base href="${baseHref}">${injectedScript}</head>`
        );
      } else {
        html = `<base href="${baseHref}">${injectedScript}` + html;
      }

      return new Response(html, {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          // Đảm bảo loại bỏ hoàn toàn các rào cản iframe
          "X-Frame-Options": "ALLOWALL",
          "Access-Control-Allow-Origin": "*",
        },
      });
    }

    // 2. Với các tài nguyên khác (CSS, JS, Video, Audio, Ảnh), stream trực tiếp
    const resHeaders = new Headers();
    resHeaders.set("Content-Type", contentType);
    resHeaders.set("Access-Control-Allow-Origin", "*");
    if (response.headers.get("content-range")) {
      resHeaders.set("Content-Range", response.headers.get("content-range")!);
    }
    if (response.headers.get("accept-ranges")) {
      resHeaders.set("Accept-Ranges", response.headers.get("accept-ranges")!);
    }
    if (response.headers.get("content-length")) {
      resHeaders.set("Content-Length", response.headers.get("content-length")!);
    }

    return new Response(response.body, {
      status: response.status,
      headers: resHeaders,
    });
  } catch (err: any) {
    console.error("[BROWSER_PROXY_ERROR]", err);
    return new Response(
      `<html><body style="background:#111;color:#fff;font-family:sans-serif;padding:24px;">
        <h3>Không thể tải trang qua proxy</h3>
        <p style="color:#aaa;">Lỗi: ${err.message}</p>
        <p style="color:#666;font-size:12px;">Đích: ${targetUrl}</p>
      </body></html>`,
      { status: 500, headers: { "Content-Type": "text/html; charset=utf-8" } }
    );
  }
}

export async function POST(request: NextRequest) {
  const admin = await getCurrentAdmin(request);
  if (!admin) {
    return new Response("Unauthorized", { status: 401 });
  }

  const rawUrl = request.nextUrl.searchParams.get("url");
  if (!rawUrl) {
    return new Response("Missing target url", { status: 400 });
  }

  let targetUrl = rawUrl.trim();
  if (!targetUrl.startsWith("http://") && !targetUrl.startsWith("https://")) {
    targetUrl = "https://" + targetUrl;
  }

  try {
    const parsedTarget = new URL(targetUrl);
    if (parsedTarget.origin === request.nextUrl.origin) {
      return new Response("Invalid proxy target", { status: 400 });
    }
    const domain = parsedTarget.hostname;
    const bodyBuffer = await request.arrayBuffer();
    const contentType = request.headers.get("content-type") || "application/x-www-form-urlencoded";

    const reqHeaders: Record<string, string> = {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
      "Content-Type": contentType,
      Referer: parsedTarget.origin + "/",
      Origin: parsedTarget.origin,
    };

    if (cookieStoreByDomain[domain]) {
      reqHeaders["Cookie"] = cookieStoreByDomain[domain];
    }

    const response = await fetch(targetUrl, {
      method: "POST",
      headers: reqHeaders,
      body: bodyBuffer,
      redirect: "follow",
    });

    const setCookieHeaders = response.headers.getSetCookie
      ? response.headers.getSetCookie()
      : [response.headers.get("set-cookie")].filter(Boolean) as string[];

    if (setCookieHeaders.length > 0) {
      const existingCookies = (cookieStoreByDomain[domain] || "")
        .split(";")
        .map((c) => c.trim())
        .filter(Boolean);
      const cookieMap = new Map<string, string>();
      for (const cookie of existingCookies) {
        const [k, v] = cookie.split("=");
        if (k) cookieMap.set(k.trim(), v ? v.trim() : "");
      }

      for (const sc of setCookieHeaders) {
        const firstPart = sc.split(";")[0];
        if (firstPart) {
          const [k, v] = firstPart.split("=");
          if (k) cookieMap.set(k.trim(), v ? v.trim() : "");
        }
      }

      cookieStoreByDomain[domain] = Array.from(cookieMap.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join("; ");
    }

    // Nếu trả về JSON hoặc Text từ API (VD: các API nội bộ của web khi đăng nhập)
    const respContentType = response.headers.get("content-type") || "";
    if (respContentType.includes("application/json") || respContentType.includes("text/plain")) {
      const respBuffer = await response.arrayBuffer();
      return new Response(respBuffer, {
        status: response.status,
        headers: {
          "Content-Type": respContentType,
          "Access-Control-Allow-Origin": "*",
        },
      });
    }

    // Nếu trả về redirect hoặc HTML, chuyển hướng người dùng tiếp tục trong proxy
    const finalUrl = response.url || targetUrl;
    return NextResponse.redirect(
      new URL(`/api/admin/browser-proxy?url=${encodeURIComponent(finalUrl)}`, request.url)
    );
  } catch (err: any) {
    console.error("[BROWSER_PROXY_POST_ERROR]", err);
    return new Response(`Lỗi gửi form: ${err.message}`, { status: 500 });
  }
}

