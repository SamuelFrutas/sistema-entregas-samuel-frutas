// Não guarda o painel nem as entregas: tudo vem sempre da internet, na versão mais nova.
// Sem internet, mostra só um aviso com o botão para tentar de novo.
const OFFLINE='<!doctype html><html lang="pt-BR"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sem internet</title><body style="margin:0;min-height:100vh;display:grid;place-content:center;text-align:center;gap:14px;padding:24px;background:#03101a;color:#f4f8fb;font:16px system-ui,sans-serif"><h1 style="margin:0;font-size:24px">Sem internet</h1><p style="margin:0;color:#a3bac9">O painel precisa de internet para mostrar as entregas.</p><button onclick="location.reload()" style="border:0;border-radius:10px;background:#18f57e;color:#03101a;font-weight:800;font-size:15px;min-height:48px">TENTAR DE NOVO</button></body></html>';
self.addEventListener("install",()=>self.skipWaiting());
self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));
self.addEventListener("fetch",event=>{
  if(event.request.mode!=="navigate")return;
  event.respondWith(fetch(event.request).catch(()=>new Response(OFFLINE,{headers:{"Content-Type":"text/html; charset=utf-8"}})));
});
