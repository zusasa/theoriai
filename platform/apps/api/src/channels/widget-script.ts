/** Embeddable website widget: branding + bilingual chat + history.
 *  Secure API: hashed public key, rate-limited gateway, CORS. */
export const WIDGET_JS = `(function(){
  var s=document.currentScript, key=s.dataset.sheszoKey, api=(s.dataset.api||"").replace(/\\/$/,"");
  if(!key||!api) return;
  var session=localStorage.getItem("sheszo.session")||("web-"+Math.random().toString(36).slice(2)+Date.now());
  localStorage.setItem("sheszo.session",session);
  var history=JSON.parse(localStorage.getItem("sheszo.history."+session)||"[]");
  var btn=document.createElement("button"); btn.textContent="Chat";
  btn.style.cssText="position:fixed;right:20px;bottom:20px;z-index:99999;background:#0ea5e9;color:#fff;border:0;border-radius:999px;padding:14px 20px;font:600 15px system-ui;box-shadow:0 12px 32px rgba(2,32,71,.3);cursor:pointer";
  var panel=document.createElement("div");
  panel.style.cssText="position:fixed;right:20px;bottom:84px;z-index:99999;width:min(360px,calc(100vw - 40px));height:480px;display:none;flex-direction:column;background:rgba(255,255,255,.92);backdrop-filter:blur(18px);border:1px solid rgba(0,0,0,.08);border-radius:24px;box-shadow:0 24px 60px rgba(2,32,71,.25);overflow:hidden;font-family:system-ui";
  panel.innerHTML='<div id="shz-head" style="padding:16px;font-weight:700"></div><div id="shz-msgs" style="flex:1;overflow:auto;padding:0 16px"></div><form id="shz-form" style="display:flex;gap:8px;padding:12px"><input id="shz-input" style="flex:1;border:1px solid #ddd;border-radius:999px;padding:10px 14px" placeholder="Message / Mensaje"><button style="background:#0ea5e9;color:#fff;border:0;border-radius:999px;padding:10px 16px">Send</button></form>';
  document.body.append(btn,panel);
  var msgs=panel.querySelector("#shz-msgs");
  function render(){ msgs.innerHTML=history.map(function(m){return '<div style="margin:8px 0;text-align:'+(m.from==="me"?"right":"left")+'"><span style="display:inline-block;padding:9px 13px;border-radius:16px;background:'+(m.from==="me"?"#0ea5e9;color:#fff":"#eef4fa")+'">'+m.text.replace(/</g,"&lt;")+"</span></div>"}).join(""); msgs.scrollTop=msgs.scrollHeight; }
  fetch(api+"/widget/"+encodeURIComponent(key)+"/config").then(function(r){return r.json()}).then(function(c){
    panel.querySelector("#shz-head").textContent=(c.businessName||"Chat")+" · "+(c.agentName||"Assistant");
    if(!history.length&&c.greeting){ history.push({from:"agent",text:c.greeting.en}); render(); }
  }).catch(function(){});
  render();
  btn.onclick=function(){ panel.style.display=panel.style.display==="none"?"flex":"none"; };
  panel.querySelector("#shz-form").onsubmit=function(ev){ ev.preventDefault();
    var input=panel.querySelector("#shz-input"), text=input.value.trim(); if(!text) return; input.value="";
    history.push({from:"me",text:text}); render();
    fetch(api+"/widget/"+encodeURIComponent(key)+"/messages",{method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({text:text,externalId:session})}).then(function(r){return r.json()}).then(function(r){
        history.push({from:"agent",text:r.reply||"Thank you."});
        localStorage.setItem("sheszo.history."+session,JSON.stringify(history.slice(-50))); render();
      }).catch(function(){ history.push({from:"agent",text:"Connection error — please try again."}); render(); });
  };
})();`;
