/**
 * Embeddable website widget loader.
 * Snippet: <script src="https://<api>/v1/widget.js" data-business="slug"
 *   data-color="#0ea5e9" async></script>
 * data-business is a public ROUTING slug (or install public_id) resolved
 * server-side; never an auth credential. cdn.sheszo.app is not deployed by
 * us — loader is API-served until owner connects domain (EMBED_CDN.md).
 * Duplicate-init guard, Shadow DOM, graceful failure, launcher + full chat
 * UI, session persistence (token hashed server-side), history, typing,
 * timestamps, online/offline, delivery states, polling reconnect, mobile,
 * minimize/close. User text via textContent only (sanitized).
 */
export const WIDGET_JS = `(function(){
  if (window.__sheszoWidget) return; window.__sheszoWidget = true;
  var s = document.currentScript; if (!s) return;
  var business = s.dataset.business || s.dataset.sheszoInstall || s.dataset.sheszoKey;
  var color = /^#[0-9a-fA-F]{6}$/.test(s.dataset.color || "") ? s.dataset.color : "#0ea5e9";
  var side = s.dataset.position === "bottom-left" ? "left" : "right";
  var api = (s.dataset.api || new URL(s.src).origin + "/v1").replace(/\\/$/, "");
  if (!business) { console.warn("[sheszo] data-business is required"); return; }
  var base = api + "/chat/" + encodeURIComponent(business);
  var session = null;
  try {
    session = localStorage.getItem("sheszo.session." + business);
    if (!session) { session = "web-" + Math.random().toString(36).slice(2) + Date.now().toString(36);
      localStorage.setItem("sheszo.session." + business, session); }
  } catch (e) { session = "web-" + Date.now().toString(36); }
  var host = document.createElement("div"); host.id = "sheszo-widget-host";
  document.body.appendChild(host);
  var root = host.attachShadow ? host.attachShadow({ mode: "open" }) : host;
  var style = document.createElement("style");
  style.textContent =
    ".launcher{position:fixed;bottom:20px;" + side + ":20px;z-index:2147483000;background:" + color +
      ";color:#fff;border:0;border-radius:999px;padding:14px 20px;font:600 15px system-ui;cursor:pointer;box-shadow:0 12px 32px rgba(2,32,71,.3)}" +
    ".panel{position:fixed;bottom:84px;" + side + ":20px;z-index:2147483000;width:min(380px,calc(100vw - 24px));height:min(560px,calc(100dvh - 110px));display:none;flex-direction:column;background:rgba(255,255,255,.96);backdrop-filter:blur(18px);border:1px solid rgba(0,0,0,.08);border-radius:24px;box-shadow:0 24px 60px rgba(2,32,71,.25);overflow:hidden;font-family:system-ui;color:#0b1220}" +
    "@media (max-width:480px){.panel{bottom:0;" + side + ":0;width:100vw;height:100dvh;border-radius:0}}" +
    ".head{display:flex;align-items:center;gap:10px;padding:14px 16px;border-bottom:1px solid rgba(0,0,0,.07)}" +
    ".head img{width:36px;height:36px;border-radius:50%;object-fit:cover}" +
    ".name{font-weight:700}.status{font-size:12px;color:#5b6b7f}.spacer{flex:1}" +
    ".iconbtn{background:none;border:0;font-size:18px;cursor:pointer;padding:4px 8px}" +
    ".msgs{flex:1;overflow:auto;padding:14px 16px}.row{margin:8px 0}.row.me{text-align:right}" +
    ".bubble{display:inline-block;max-width:82%;padding:9px 13px;border-radius:16px;background:#eef4fa;white-space:pre-wrap;word-break:break-word;text-align:left}" +
    ".row.me .bubble{background:" + color + ";color:#fff}" +
    ".meta{font-size:11px;color:#8aa;margin-top:2px}" +
    ".typing{font-size:13px;color:#5b6b7f;padding:0 16px 6px;display:none}" +
    ".error{color:#dc2626;font-size:13px;padding:0 16px 8px;display:none}" +
    ".form{display:flex;gap:8px;padding:12px;border-top:1px solid rgba(0,0,0,.07)}" +
    ".form input{flex:1;border:1px solid #d7e3ee;border-radius:999px;padding:11px 14px;font:inherit;min-width:0}" +
    ".form button{background:" + color + ";color:#fff;border:0;border-radius:999px;padding:11px 18px;cursor:pointer;font-weight:700}";
  root.appendChild(style);
  var launcher = document.createElement("button");
  launcher.className = "launcher"; launcher.textContent = "Chat";
  launcher.setAttribute("aria-label", "Open chat");
  var panel = document.createElement("div"); panel.className = "panel";
  panel.setAttribute("role", "dialog"); panel.setAttribute("aria-label", "Chat");
  panel.innerHTML =
    '<div class="head"><img alt="" style="display:none"><div><div class="name">Chat</div>' +
    '<div class="status">Connecting…</div></div><div class="spacer"></div>' +
    '<button class="iconbtn" data-act="min" aria-label="Minimize">–</button>' +
    '<button class="iconbtn" data-act="close" aria-label="Close">×</button></div>' +
    '<div class="msgs"></div><div class="typing">Agent is typing…</div><div class="error"></div>' +
    '<form class="form"><input placeholder="Message / Mensaje" aria-label="Message">' +
    '<button type="submit">Send</button></form>';
  root.appendChild(launcher); root.appendChild(panel);
  var msgsEl = panel.querySelector(".msgs"), statusEl = panel.querySelector(".status"),
    nameEl = panel.querySelector(".name"), imgEl = panel.querySelector("img"),
    typingEl = panel.querySelector(".typing"), errorEl = panel.querySelector(".error"),
    inputEl = panel.querySelector("input");
  var seen = {}, failures = 0;
  function fmt(iso) { try { return iso ? new Date(iso).toLocaleTimeString([], {hour:"numeric",minute:"2-digit"}) : ""; } catch(e){ return ""; } }
  function add(m) {
    if (m.id && seen[m.id]) return; if (m.id) seen[m.id] = true;
    var row = document.createElement("div");
    row.className = "row" + ((m.direction === "inbound" || m.from === "me") ? " me" : "");
    var b = document.createElement("span"); b.className = "bubble";
    b.textContent = m.body || m.text || "";
    var meta = document.createElement("div"); meta.className = "meta";
    meta.textContent = [m.sender || "", fmt(m.created_at), m.delivery_status || ""].filter(Boolean).join(" · ");
    row.appendChild(b); row.appendChild(meta); msgsEl.appendChild(row);
    msgsEl.scrollTop = msgsEl.scrollHeight;
  }
  function setStatus(label) { statusEl.textContent = label; }
  function showError(t) { errorEl.textContent = t || ""; errorEl.style.display = t ? "block" : "none"; }
  function poll() {
    fetch(base + "/messages?session=" + encodeURIComponent(session))
      .then(function(r){ if(!r.ok) throw new Error(r.status); return r.json(); })
      .then(function(r){ failures = 0; setStatus(navigator.onLine ? "Online" : "Offline — we will reply here");
        (r.messages || []).forEach(add); })
      .catch(function(){ failures++; setStatus("Connection lost — reconnecting…"); })
      .finally(function(){ setTimeout(poll, Math.min(30000, 4000 * Math.pow(1.6, failures))); });
  }
  fetch(base + "/config").then(function(r){ if(!r.ok) throw new Error(r.status); return r.json(); })
    .then(function(c){
      nameEl.textContent = (c.businessName || "Chat") + " · " + (c.agentName || "Assistant");
      if (c.logoUrl) { imgEl.src = c.logoUrl; imgEl.style.display = "block"; }
      setStatus(c.published === false ? "Online — human follow-up" : "Online");
      if (c.greeting && c.greeting.en) add({ sender: c.agentName, text: c.greeting.en });
      poll();
    })
    .catch(function(){ setStatus("Chat unavailable right now");
      showError("We could not load chat. Please try again later."); });
  window.addEventListener("online", function(){ setStatus("Online"); });
  window.addEventListener("offline", function(){ setStatus("Offline — we will reply here"); });
  launcher.onclick = function(){
    panel.style.display = panel.style.display === "flex" ? "none" : "flex";
    if (panel.style.display === "flex") inputEl.focus();
  };
  panel.querySelector('[data-act="min"]').onclick = function(){ panel.style.display = "none"; };
  panel.querySelector('[data-act="close"]').onclick = function(){ panel.style.display = "none"; };
  panel.querySelector("form").onsubmit = function(ev){
    ev.preventDefault();
    var text = inputEl.value.trim(); if (!text) return; inputEl.value = "";
    add({ from: "me", sender: "You", text: text, delivery_status: "sending" });
    typingEl.style.display = "block"; showError("");
    fetch(base + "/messages", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: text, externalId: session, conversationExternalId: session }) })
      .then(function(r){ if(!r.ok) throw new Error(r.status); return r.json(); })
      .then(function(r){ typingEl.style.display = "none";
        add({ sender: "Agent", delivery_status: "delivered",
          text: r.reply || "Thanks — a team member will reply here." }); })
      .catch(function(){ typingEl.style.display = "none";
        showError("Message failed to send — check your connection and try again."); });
  };
})();`;
