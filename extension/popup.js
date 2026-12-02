const msgEl = document.getElementById("msg");
const loginForm = document.getElementById("loginForm");
const loggedInBox = document.getElementById("loggedInBox");
const serverUrlInput = document.getElementById("serverUrl");
const identifierInput = document.getElementById("identifier");
const passwordInput = document.getElementById("password");
const loginBtn = document.getElementById("loginBtn");
const refreshBtn = document.getElementById("refreshBtn");
const logoutBtn = document.getElementById("logoutBtn");
const saveAllImagesBtn = document.getElementById("saveAllImagesBtn");
const infoServer = document.getElementById("infoServer");
const infoUser = document.getElementById("infoUser");
const infoTags = document.getElementById("infoTags");

function showMsg(text, type) {
  msgEl.textContent = text;
  msgEl.className = `msg ${type}`;
}

function clearMsg() {
  msgEl.textContent = "";
  msgEl.className = "msg";
}

function render(cfg) {
  if (cfg.serverUrl) serverUrlInput.value = cfg.serverUrl;
  if (cfg.token && cfg.user) {
    loginForm.style.display = "none";
    loggedInBox.style.display = "block";
    infoServer.textContent = cfg.serverUrl;
    infoUser.textContent = cfg.user.username || cfg.user.email;
    infoTags.textContent = `${(cfg.tags || []).length} tag`;
  } else {
    loggedInBox.style.display = "none";
    loginForm.style.display = "block";
  }
}

chrome.runtime.sendMessage({ type: "GET_CONFIG" }, (res) => {
  if (res?.ok) render(res);
  else render({});
});

loginForm.addEventListener("submit", (e) => {
  e.preventDefault();
  clearMsg();
  loginBtn.disabled = true;
  loginBtn.textContent = "Đang kết nối...";

  chrome.runtime.sendMessage(
    {
      type: "LOGIN",
      serverUrl: serverUrlInput.value,
      identifier: identifierInput.value,
      password: passwordInput.value,
    },
    (res) => {
      loginBtn.disabled = false;
      loginBtn.textContent = "Kết nối & Đăng nhập";
      if (!res?.ok) {
        showMsg(res?.error || "Đăng nhập thất bại", "error");
        return;
      }
      passwordInput.value = "";
      showMsg("Đăng nhập thành công!", "ok");
      render(res);
    }
  );
});

refreshBtn.addEventListener("click", () => {
  clearMsg();
  refreshBtn.disabled = true;
  chrome.runtime.sendMessage({ type: "REFRESH_TAGS" }, (res) => {
    refreshBtn.disabled = false;
    if (!res?.ok) {
      showMsg(res?.error || "Không thể làm mới tag", "error");
      if (res?.requireAuth) render({ serverUrl: serverUrlInput.value });
      return;
    }
    infoTags.textContent = `${res.tags.length} tag`;
    showMsg(`Đã đồng bộ ${res.tags.length} tag (ưu tiên nhiều video).`, "ok");
  });
});

logoutBtn.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "LOGOUT" }, () => {
    clearMsg();
    render({ serverUrl: serverUrlInput.value });
  });
});

saveAllImagesBtn.addEventListener("click", () => {
  clearMsg();
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs?.[0];
    if (!tab?.id) {
      showMsg("Không tìm thấy tab đang mở", "error");
      return;
    }
    chrome.tabs.sendMessage(tab.id, { type: "SAVE_ALL_PAGE_IMAGES" }, (res) => {
      if (chrome.runtime.lastError || !res?.ok) {
        showMsg(res?.error || "Hãy tải lại (F5) trang web rồi thử lại", "error");
        return;
      }
      window.close();
    });
  });
});
