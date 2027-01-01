
(()=>{"use strict";
const $=s=>document.querySelector(s),KEY="samuel_entregador_novo_v1";
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-")};
function getPhone(){const saved=String(localStorage.getItem("sabor_real_whatsapp")||"").replace(/\D/g,"");return saved||"5521972837869"}
let items=[],page="home",draft={},step=1,editing=null,query="",reorderMode=false,ratePerDelivery=Number(localStorage.getItem("sabor_real_valor_entrega_centavos"))||0,lastRenderedDay=today();const PHONE_KEY="sabor_real_whatsapp",DEFAULT_PHONE="5521972837869";
const money=c=>c==null?"—":(c/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const cents=s=>{let v=String(s||"").trim().replace(/R\$\s?/i,"").replace(/\s/g,"");if(!v)return null;if(v.includes(","))v=v.replace(/\./g,"").replace(",",".");v=v.replace(/[^0-9.]/g,"");if((v.match(/\./g)||[]).length>1)return null;let n=Number(v);return Number.isFinite(n)&&n>=0?Math.round(n*100):null};
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

const DB_NAME="modo-entregador-local",DB_VERSION=2,STORE="entregas";
let db,saveQueue=Promise.resolve(),syncBusy=false,syncRetryTimer=null,syncRetryAttempt=0,cloudModulePromise,firebaseConnected=false,cloudConnectPromise=null,cloudRetryTimer=null,cloudRetryAttempt=0;
function openDB(){return new Promise((resolve,reject)=>{const r=indexedDB.open(DB_NAME,DB_VERSION);r.onupgradeneeded=()=>{const d=r.result;if(!d.objectStoreNames.contains(STORE)){const s=d.createObjectStore(STORE,{keyPath:"localId"});s.createIndex("realizada","realizada");s.createIndex("criadoEm","criadoEm")}if(!d.objectStoreNames.contains("meta"))d.createObjectStore("meta",{keyPath:"key"})};r.onsuccess=()=>{db=r.result;db.onversionchange=()=>db.close();resolve(db)};r.onerror=()=>reject(r.error);r.onblocked=()=>reject(new Error("Feche outras abas do aplicativo para atualizar o banco."))})}
function readAll(){return new Promise((resolve,reject)=>{const t=db.transaction(STORE,"readonly"),r=t.objectStore(STORE).getAll();r.onsuccess=()=>resolve(r.result||[]);r.onerror=()=>reject(r.error);t.onerror=()=>reject(t.error)})}
function persistOne(e){saveQueue=saveQueue.catch(()=>{}).then(()=>new Promise((resolve,reject)=>{if(!db){reject(new Error("Banco local ainda não foi aberto."));return}if(!items.includes(e)){resolve();return}if(!e.localId)e.localId=crypto.randomUUID();if(!e.dataEntrega)e.dataEntrega=e.dia||today();e.sincronizacao=e.sync==="SINCRONIZADA"?"SINCRONIZADA":"PENDENTE";if(!e.criadoEm)e.criadoEm=new Date().toISOString();e.atualizadoEm=new Date().toISOString();const t=db.transaction(STORE,"readwrite");t.objectStore(STORE).put(e);t.oncomplete=resolve;t.onerror=()=>reject(t.error||new Error("Falha ao gravar entrega local."));t.onabort=()=>reject(t.error||new Error("Gravação local cancelada."))}));return saveQueue}
function persistItems(){saveQueue=saveQueue.catch(()=>{}).then(()=>new Promise((resolve,reject)=>{if(!db){reject(new Error("Banco local ainda não foi aberto."));return}const t=db.transaction(STORE,"readwrite"),s=t.objectStore(STORE);items.forEach(e=>{if(!e.localId)e.localId=crypto.randomUUID();if(!e.dataEntrega)e.dataEntrega=e.dia||today();e.sincronizacao=e.sync==="SINCRONIZADA"?"SINCRONIZADA":"PENDENTE";if(!e.criadoEm)e.criadoEm=new Date().toISOString();e.atualizadoEm=new Date().toISOString();s.put(e)});t.oncomplete=resolve;t.onerror=()=>reject(t.error||new Error("Falha ao gravar no banco local."));t.onabort=()=>reject(t.error||new Error("Gravação local cancelada."))}));return saveQueue}
async function load(){await openDB();const records=await readAll();items=records.map((r,i)=>{const remoteId=Number(r.firestoreId||r.id);const id=Number.isSafeInteger(remoteId)&&remoteId!==0?remoteId:-(Date.now()*1000+i+1);const syncState=r.sync||r.sincronizacao||"PENDENTE";return {...r,id,localId:r.localId||("migrado:"+id),dia:r.dia||r.dataEntrega||today(),sync:syncState,firestoreId:r.firestoreId||(syncState==="SINCRONIZADA"&&Number.isSafeInteger(remoteId)&&remoteId!==0?String(remoteId):null)}})}
function nextLocalId(){return -1-Math.max(0,...items.filter(e=>Number(e.id)<0).map(e=>Math.abs(Number(e.id))))}
function save(){updateConnectionStatus();persistItems().then(()=>syncPending()).catch(e=>{console.error("Persistência local:",e);toast("Não foi possível salvar no aparelho.")})}

function toast(s){const t=$("#toast");t.textContent=s;t.classList.remove("hidden");clearTimeout(toast.timer);toast.timer=setTimeout(()=>t.classList.add("hidden"),2600)}
function updateConnectionStatus(){const el=$("#connectionStatus");if(!el)return;const online=navigator.onLine;const waiting=items.some(isPendingItem);const conn=online?'<span class="conn online"><i class="dot"></i> ONLINE</span>':'<span class="conn offline"><i class="dot"></i> OFFLINE</span>';const sync=waiting?(online?'<span class="syncstate waiting"><i class="dot"></i> PENDENTE DE ENVIO</span>':'<span class="syncstate waiting"><i class="dot"></i> AGUARDANDO INTERNET</span>'):(firebaseConnected?'<span class="syncstate"><i class="dot"></i> SINCRONIZADO</span>':'<span class="syncstate waiting"><i class="dot"></i> CONECTANDO AO FIREBASE</span>');el.innerHTML=conn+sync}
function loc(e){return e.semEndereco?e.referencia:[e.predio,e.bloco,e.apartamento].filter(Boolean).join(" / ")}
function addressMarkup(e){if(e.semEndereco)return '<div class="address-reference"><span class="address-caption">REFERÊNCIA</span><strong>'+esc(e.referencia||"Endereço não informado")+'</strong></div>';const parts=[["PRÉDIO",e.predio],["BLOCO",e.bloco],["APTO",e.apartamento]].filter(x=>x[1]);if(!parts.length)return '<div class="address-reference"><strong>Endereço não informado</strong></div>';return '<div class="address-badge">'+parts.map(x=>'<span class="address-part"><small>'+x[0]+'</small><b>'+esc(x[1])+'</b></span>').join('<i class="address-divider"></i>')+'</div>'}
function header(title,back="home"){return '<div class="row" style="margin:17px 0 10px"><button class="ghost" data-page="'+back+'">‹ Voltar</button><h2 style="font-size:19px;flex:2;margin:0">'+title+'</h2></div>'}
function whatsappFloat(){return "<button class=\"whatsapp-float\" data-action=\"whatsapp\" aria-label=\"WhatsApp\" title=\"Falar pelo WhatsApp\"><svg viewBox=\"0 0 32 32\" aria-hidden=\"true\"><path d=\"M16 3.2A12.6 12.6 0 0 0 5.2 22.3L3.5 28.8l6.7-1.7A12.7 12.7 0 1 0 16 3.2Zm0 22.9c-2 0-3.9-.5-5.6-1.6l-.4-.2-3.9 1 1-3.8-.3-.4A10.4 10.4 0 1 1 16 26.1Zm5.7-7.8c-.3-.2-1.8-.9-2.1-1s-.5-.2-.7.2-.8 1-1 1.2-.4.2-.7.1a8.5 8.5 0 0 1-2.5-1.5 9.4 9.4 0 0 1-1.7-2.1c-.2-.3 0-.5.1-.7l.5-.6c.2-.2.2-.4.3-.6.1-.2 0-.4 0-.6s-.7-1.7-1-2.3c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.6.1-.9.4s-1.2 1.2-1.2 2.8 1.2 3.2 1.4 3.4c.2.2 2.4 3.7 5.8 5.1.8.3 1.4.5 1.9.6.8.2 1.5.2 2 .1.6-.1 1.8-.7 2.1-1.4.3-.7.3-1.3.2-1.4-.1-.2-.3-.3-.6-.4Z\"/></svg></button>"}
function home(){let day=items.filter(e=>e.dia===today()),pending=day.filter(e=>!e.realizada),done=day.filter(e=>e.realizada);$("#app").innerHTML='<div class="hero"><div class="hero-kicker">MODO ENTREGADOR</div><h2>Resumo das entregas</h2><p>'+new Date().toLocaleDateString("pt-BR",{weekday:"long",day:"2-digit",month:"long"})+'</p><div class="quick-actions"><button class="primary" data-action="new">＋ NOVA ENTREGA</button><button data-page="day"><svg class="quick-action-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="7.5" r="3.5"/><path d="M5 21v-2a7 7 0 0 1 14 0v2z"/></svg> MEU DIA</button></div></div><div class="section">ACOMPANHAMENTO DE HOJE</div><div class="grid home-delivery-grid"><button class="stat primary-stat home-delivery-stat" data-page="pending"><span class="home-stat-heading"><i class="home-stat-icon pending-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></i><span>ENTREGAS PENDENTES</span></span><b>'+pending.length+'</b><small>Toque para acompanhar</small><i class="home-stat-arrow"><svg viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg></i></button><button class="stat home-delivery-stat completed-stat" data-page="completed"><span class="home-stat-heading"><i class="home-stat-icon completed-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/><circle cx="12" cy="12" r="9"/></svg></i><span>ENTREGAS REALIZADAS</span></span><b>'+done.length+'</b><small>Toque para consultar</small><i class="home-stat-arrow"><svg viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg></i></button></div><section class="daily-word" id="dailyWord"><div class="daily-word-head"><i class="daily-word-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M5 7c2.5-2 4.8-2 7 0v13c-2.2-2-4.5-2-7 0zM19 7c-2.5-2-4.8-2-7 0v13c2.2-2 4.5-2 7 0z"/></svg></i> PALAVRA DO DIA</div><div class="daily-word-loading">Buscando uma mensagem de fé...</div></section>'+whatsappFloat();loadDailyWord()}

function startNew(){page="form";draft={dia:today(),predio:"",bloco:"",apartamento:"",semBloco:false,semEndereco:false,referencia:"",observacaoEntrega:"",valor:null,pagamentoInicial:"NAO_PAGO"};editing=null;step=1;form()}
function form(){let h='<div class="row" style="margin:17px 0 10px"><button class="ghost" data-action="backStep">‹ Voltar</button><h2 style="font-size:19px;flex:2;margin:0">'+(editing?"Editar entrega":"Nova Entrega")+'</h2></div>';h+='<div class="steps">'+["1 • Local","2 • Pagamento","3 • Revisão"].map((s,i)=>'<div class="step '+(step===i+1?"active":"")+'">'+s+'</div>').join("")+'</div>';
if(step===1){h+='<div class="section">LOCAL DA ENTREGA</div><div class="row"><input class="field" id="predio" placeholder="Prédio *" inputmode="numeric" value="'+esc(draft.predio)+'"><input class="field" id="bloco" placeholder="Bloco *" inputmode="numeric" value="'+esc(draft.bloco)+'" '+(draft.semBloco||draft.semEndereco?"disabled":"")+'></div><input class="field" id="apto" placeholder="Apartamento *" inputmode="numeric" value="'+esc(draft.apartamento)+'"><label class="check"><input type="checkbox" id="semBloco" '+(draft.semBloco?"checked":"")+'> Prédio não possui bloco</label><label class="check"><input type="checkbox" id="letras" '+(draft.letras?"checked":"")+'> Permitir letras no bloco</label><label class="check"><input type="checkbox" id="semEndereco" '+(draft.semEndereco?"checked":"")+'> Entrega sem endereço</label><input class="field '+(!draft.semEndereco?"hidden":"")+'" id="referencia" placeholder="Endereço / referência *" value="'+esc(draft.referencia)+'"><input class="field" id="obsEnt" placeholder="Observação da entrega (opcional)" value="'+esc(draft.observacaoEntrega)+'"><p class="hint">Sem bloco? Marque a opção. Sem endereço? Informe uma referência.</p><button class="primary wide" data-action="step1">CONTINUAR ›</button>'}
if(step===2){h+='<div class="section">SITUAÇÃO DO PAGAMENTO</div><div class="panel"><label class="choice"><input type="radio" name="pay" value="PAGO_ADIANTADO" '+(draft.pagamentoInicial==="PAGO_ADIANTADO"?"checked":"")+'> <span><b>Pago adiantado</b><br><small class="muted">Cliente já pagou. Não precisa informar valor.</small></span></label><label class="choice"><input type="radio" name="pay" value="NAO_PAGO" '+(draft.pagamentoInicial==="NAO_PAGO"?"checked":"")+'> <span><b>Não pago</b><br><small class="muted">Cliente vai pagar na entrega. Informe o valor.</small></span></label><label class="choice"><input type="radio" name="pay" value="NAO_INFORMADO" '+(draft.pagamentoInicial==="NAO_INFORMADO"?"checked":"")+'> <span><b>Não informado</b><br><small class="muted">Não tenho o valor da entrega.</small></span></label></div><label>Valor da compra '+(draft.pagamentoInicial==="NAO_PAGO"?"*":"(opcional)")+'</label><input class="field" id="valor" placeholder="R$ 0,00" inputmode="decimal" value="'+esc(draft.valorTexto||"")+'"><button class="primary wide" data-action="step2">CONTINUAR ›</button>'}
if(step===3){h+='<div class="section">CONFIRA OS DADOS DA ENTREGA</div><div class="panel review-panel"><div class="section">LOCALIZAÇÃO</div><div class="review-value">'+esc(loc(draft))+'</div>'+(draft.semEndereco?'<p class="hint">Entrega sem endereço cadastrado</p>':'<div class="review-grid">'+(draft.predio?'<div><small>PRÉDIO</small><b>'+esc(draft.predio)+'</b></div>':'')+(!draft.semBloco&&draft.bloco?'<div><small>BLOCO</small><b>'+esc(draft.bloco)+'</b></div>':'')+(draft.apartamento?'<div><small>APARTAMENTO</small><b>'+esc(draft.apartamento)+'</b></div>':'')+'</div>')+(draft.referencia?'<div class="review-line"><small>REFERÊNCIA</small><b>'+esc(draft.referencia)+'</b></div>':'')+'<div class="review-line"><small>OBSERVAÇÃO INICIAL</small><b>'+esc(draft.observacaoEntrega||"Nenhuma observação informada")+'</b></div><hr style="border-color:var(--line)"><div class="section">PAGAMENTO</div><div class="review-line"><small>SITUAÇÃO</small><b>'+esc(labelInitial(draft.pagamentoInicial))+'</b></div><div class="review-line"><small>VALOR DA COMPRA</small><b class="money">'+money(draft.valor)+'</b></div></div><p class="hint">Confira endereço, observação e pagamento antes de confirmar.</p><button class="primary wide" data-action="confirm">CONFIRMAR ENTREGA</button>'}

$("#app").innerHTML=h;
if(step===1){$("#bloco").setAttribute("inputmode",draft.letras?"text":"numeric");const syncAddress=()=>{const no=$("#semEndereco").checked,sb=$("#semBloco").checked;$("#referencia").classList.toggle("hidden",!no);$("#predio").disabled=no;$("#bloco").disabled=no||sb;$("#apto").disabled=no;$("#semBloco").disabled=no;$("#letras").disabled=no||sb};syncAddress()}
}
function settings(){const phone=getPhone();$("#app").innerHTML=header("Configurações")+'<div class="panel"><div class="section">WHATSAPP DE CONTATO</div><label for="whatsNumber">Número com código do país e DDD</label><input class="field" id="whatsNumber" inputmode="numeric" placeholder="5521999999999" value="'+esc(phone)+'"><p class="hint">Informe 55 + DDD + número. O botão da tela inicial abrirá uma conversa com este contato.</p><button class="primary wide" data-action="savePhone">SALVAR NÚMERO</button></div>'}function labelInitial(s){return s==="PAGO_ADIANTADO"?"Pago":s==="NAO_PAGO"?"Não pago":"Não informado"}
function card(e){
 const place=loc(e)||"Endereço não informado",payment=e.formaPagamento==="CARTAO"?"Cartão":e.formaPagamento==="DINHEIRO"?"Dinheiro":e.formaPagamento||"—";
 const paymentIcon=e.formaPagamento==="CARTAO"?'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M3 10h18M7 15h4"/></svg>':'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M6 9h.01M18 15h.01"/></svg>';
 const seq=String(items.filter(x=>x.dia===e.dia).sort((a,b)=>a.id-b.id).findIndex(x=>x.id===e.id)+1).padStart(2,"0");
 const parcelIcon='<img class="delivery-icon" src="data:image/webp;base64,UklGRroHAABXRUJQVlA4WAoAAAAQAAAAUwAATQAAQUxQSMkBAAABJ/D+/4gIDwm17YaN9MRArwyiYbCFsPxRWZad2QUQ0f8JqKo/P1XqU9uP26r6+1Pf+n5r+HFYH4dP3ZwcLj4vQaOP6uTjHuBg+1TVt6rcBmtqXvn5/gzoU7hS33olZ/Vxv9mqAbfizIFLDbwwfSeFHDmPWTt4/iPeP8r8HWo6f66l86d8apeL/wQ3Pl0wUSBn1qeqJkGrBpAH7SY36RrwwpoGaaB2aByxpmtALqAAAwfpGgBqsF30FS98GgecwfIMYhMvfEoNFEilzYkbHxfJd3IkBNBlNDbppuxJJ3bRRfPsVEhPFw04utnxa7gTeWc9A/JWav03YjHupBdSgbP0kpA+s/CC/dl5kB35FmwCfSdY1QAj/XArAIyFzjuxs8vmLqSAXeD63AiAANVoUn3qBDLYnvz5OQjGCypd7WJhKgxU616+scYsmlTyF6Syuj4HxgV/Ca5pW4NcjE26sKhgDYLGjV1O3AfZRJMbB9OZ7RsCqYGT3OTM6LYpgzgymmgC0oAr65KdoA48DlLoWkg1IDfBjjgiDQawoR0JJFdiRqrSe7yk2xjlQV6KJZ0HHWqk+yvu2oFX1NA4U9LbkUHO7saikV4mJ7wEAFZQOCDKBQAAcBkAnQEqVABOAD6lRptJJiQioS34nSjAFIlsAMk//tC/R18LvJxsO0ydj5gHOo8yHnB+ljeYPQd6XDyjrw3xp7biBjFQPjXI6pEaB5Tvqpdbcx4u7jHsK0NuqZm7TjS87SSkI/nsMjmlROSjI9lLfTHQamldlzBXfZ6MraaJZS+hSmMeEUQ8sFWjhD55i8GTCyIxouh2qdy3jBR+kz5xN8GcUN0wVq14AtO+9XrauiwzaTLBGeYNml3fmnFuq9wv6too+Nx62d+4zdZ+FWF7M2jeTcAA/vxNNhwkMyG5OexZIoWDiG3LlXH0skWOsSQUb/OYsQBo3s00b5NAXe4JVDT8pX6FgFFoSWwGIYrD6ke328G6nG/VXg9VBNcQKr6NtxyzR8Y5PVrBTI64v2Q2LG/QfVQq9xWzhzxR5s1Hl1MIT+VDPGkSuqAiUlaWo/usz16WOYXI1JCuZneVL8bpFmSE8xtdQT0GpoDuv9zOm8KjtwkQ4qnun4Lup6LS77PqqMQS7cZev9LX2r/LB9H3akSrLC+7IY3P5VWpsZj+JWOymXISHMl/twqjTiNCEzd1i6Wj7fXTz6rtuTSAM2H1lPNKT46hoZZ9kBF/05nHG13CjytrdAxBVx7p/1g2ZOw6p+D4IT/GJQ2Kll3OctiSbc3J7/iD6XuPnzOgYK0QQD1k4aa4t7g5KMHKQOYi4UXf2XN9POpx5Kj6lBUjuiUUvhFpl029GODt6fVyb6iIBG9r7q97HW97L+vdwv5tzKRqX5UETeWE91Ggo45ptV6IDsqPoJ44Pr8QVxjxOVDsc1+ljZZas5W4bd4z3vag2vCvslNC2HDT9c1TIqOFJQafnXDCF3xBtHTIalpwL7eBVxJhpWVrjVhQBPnHxIiNKPXnxeOcYHFmeyOPJzZRTwLUh0kz2RUNTwsSRczcJSXKuvuKe4cicCwzC16CgOZAhZXXeo9JoE5gRrkyTuBavwMXn7fFO8bT8XY8SlPieW/nr9mu31I2DAC/e1bzc64F16wzJn2Ags7IGQZ1Je/iKZV7UWvckEz9PCDlfqFM+A0H/wy/UzcQtfpVT7vlSYLrJUmSWrswSaSPX/Y8FSURa8Ae6TYTu7O1sNdyaSsAhPwZ3onV35lXfbtoxqQRd5sbpObYrDPbNYWp6ZtpoOrZ8kB7i8R4c1ZUt6uiNicp+w/hS5/CP7C6OiNM3ijKm3wtI2aVWMWzVtyikYapWYcf0W5imiImTJp+n7zHSafRdEVuo5AjDff+LEqMoi8XnjirYpprwBRTj3pkOCyj8JXGJ7tHntGkB+9S+8+YmFUTrS9V1d0eWFXE4DqqtF/gC9MakrTvCczSgyGDZq3lxUyNkwjyHjF0l3Ea2JEX0q4GyzvagpKrwSW71UurWMpSV9ZgLnVkaEeztwJ0WUvoPvLZYsTEwqsRwt4s6Dn5EBwLJRpAwyszTlRMYoJcz+7zI8EX5Qv8rnZokP9QhhB+xybBT4MycWpSLFqZsO0aJWZP+Szw4trkcOjhzSUT4DjOwHJ1QO71hoJCkTbilYWl3oFRe2eyDvFAIpnjcu2GIltBGmaIyXhufxC3DUP80xxRbdbozBg6njWKqv1sMIihaKL48e0MEe0aDmC2sq3tNzKC0SZsif6Eyp9GxxnO/o1HGHV6O8ttDL/n/g2hXNLFXXMMirdmMuukwld5K5sZIbKaxmf5b4Oh1cVpCYC5QH56tfqTRb7AnZJidDlYxw7oJips3V5uMFGPqstX4TLxYhBghNdZipg2s/p+eO00aaymZmJL6TCPmqLeNfdbAGsVucdf8rDhDThn2O/6GUtOf3ZkUQivxXkL52uvn/waURU6eFWRW2PQTEmGfKlluqZ7n8iw31R/Be/mw7B+Lw7OpCv3ITs31pkmSklfe8Rkf/LtCU/Q5EhGkiVEpp16ZRAfo4/VuViP+AkF58GWGMAtntPYKQr/kGO6xPVibX9wAAAA" alt="Sacola com frutas e localização">';
 const noteIcon='<svg class="note-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5h6l2 2v9H4zM10 2.5v2h2M6 7h4M6 9.5h4M6 12h2"/></svg>';
 return '<article data-delivery-id="'+e.id+'" class="card delivery-card '+(e.realizada?'done':'')+'"><div class="card-content">'+
 (e.demonstracao?'<div class="hint">EXEMPLO PARA TESTE</div>':'')+
 '<div class="cardtop"><span class="delivery-id">ENTREGA #'+seq+'</span>'+(!e.realizada&&reorderMode?'<span class="reorder-controls"><button class="reorder-btn" data-action="move-up" data-id="'+e.id+'" aria-label="Mover entrega para cima">↑</button><button class="reorder-btn" data-action="move-down" data-id="'+e.id+'" aria-label="Mover entrega para baixo">↓</button></span>':'')+'<span class="pill '+(e.realizada?'green':'amber')+'">'+(e.realizada?'REALIZADA':'PENDENTE')+'</span></div>'+
 '<div class="delivery-place">'+parcelIcon+addressMarkup(e)+'</div>'+
 '<div class="cardmeta purchase-total-row"><span class="purchase-total-label">Valor:</span><strong class="purchase-total-amount">'+money(e.valor)+'</strong>'+
 (!e.realizada?'<span class="payment-status '+(e.pagamentoInicial==='PAGO_ADIANTADO'?'is-paid':e.pagamentoInicial==='NAO_PAGO'?'is-unpaid':'is-unknown')+'"><i class="status-dot"></i>'+esc(labelInitial(e.pagamentoInicial))+'</span>':'')+'</div>'+
 (e.realizada?(e.resultadoPagamento==='PAGO'?'<div class="completed-payment"><span class="payment-method-icon">'+paymentIcon+'</span><span>'+(e.pagamentoInicial==="PAGO_ADIANTADO"&&!e.formaPagamento?'<b>Pago adiantado</b>':'Pago com <b>'+esc(payment)+'</b>')+'</span></div>':'<div class="completed-payment unpaid-result"><span class="payment-status is-unpaid"><i class="status-dot"></i>Não pago</span></div>'):'')+
 (!e.realizada&&e.observacaoEntrega?'<div class="cardnote">'+noteIcon+'<b>Observação:</b> '+esc(e.observacaoEntrega)+'</div>':'')+
 (e.realizada&&e.observacaoFinal?'<div class="cardnote">'+noteIcon+'<b>Observação final:</b> '+esc(e.observacaoFinal)+'</div>':'')+
 '</div><div class="actions">'+(!e.realizada?'<button data-action="edit" data-id="'+e.id+'">EDITAR</button><button class="primary" data-action="finish" data-id="'+e.id+'">FINALIZAR</button>':'<button data-action="detail" data-id="'+e.id+'">DETALHES</button>')+'</div></article>';
}

function rootReorderHint(){const root=$("#app");root.querySelectorAll(".delivery-card").forEach(c=>c.classList.add("reorder-enabled"));const hint=document.createElement("p");hint.className="reorder-hint";hint.textContent="Use as setas para definir a ordem das entregas.";const first=root.querySelector(".delivery-card");if(first)first.before(hint)}
function saveCardOrder(){[...$("#app").querySelectorAll(".delivery-card")].forEach((el,index)=>{const e=items.find(x=>x.id===Number(el.dataset.deliveryId));if(e)e.ordem=index+1});save()}
function moveCard(id,delta){const cards=[...$("#app").querySelectorAll(".delivery-card")],i=cards.findIndex(c=>Number(c.dataset.deliveryId)===id),j=i+delta;if(i<0||j<0||j>=cards.length)return;const current=cards[i],target=cards[j];if(delta<0)target.before(current);else target.after(current);saveCardOrder();list(false)}
function list(done){let arr=items.filter(e=>e.dia===today()&&e.realizada===done&&(!query||[loc(e),e.observacaoEntrega,e.observacaoFinal].join(" ").toLowerCase().includes(query.toLowerCase())));if(!done)arr.sort((a,b)=>(Number(a.ordem)||a.id)-(Number(b.ordem)||b.id));$("#app").innerHTML=header(done?"Entregas Realizadas":"Entregas Pendentes")+(done?'':'<button class="primary wide" data-action="new">＋ INSERIR NOVA ENTREGA</button>')+'<div class="toolbar"><input class="field" id="search" placeholder="Buscar entrega..." value="'+esc(query)+'"><button class="clear-round" data-action="clearSearch" aria-label="Limpar campo de busca">×</button>'+(done?'':'<button class="clear-round reorder-toggle '+(reorderMode?'active':'')+'" data-action="toggle-reorder" aria-label="Reorganizar entregas" title="Reorganizar entregas"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"/></svg></button>')+'</div>'+(arr.length?arr.map(card).join(""):'<div class="empty">Nenhuma entrega '+(done?"realizada":"pendente")+' hoje.</div>')+whatsappFloat();if(!done&&reorderMode)rootReorderHint()}
function editEntry(id){const e=items.find(x=>x.id===id);if(!e||e.realizada)return;page="form";editing=id;$("#app").innerHTML=header("Editar entrega","pending")+'<div class="panel"><div class="section">ENDEREÇO</div><div class="row"><input class="field" id="editPredio" placeholder="Prédio" inputmode="numeric" value="'+esc(e.predio||"")+'"><input class="field" id="editBloco" placeholder="Bloco" inputmode="'+(e.letras?"text":"numeric")+'" value="'+esc(e.bloco||"")+'"></div><input class="field" id="editApto" placeholder="Apartamento" inputmode="numeric" value="'+esc(e.apartamento||"")+'"><label class="check"><input type="checkbox" id="editSemBloco" '+(e.semBloco?"checked":"")+'> Prédio não possui bloco</label><label class="check"><input type="checkbox" id="editLetras" '+(e.letras?"checked":"")+'> Permitir letras no bloco</label><label class="check"><input type="checkbox" id="editSemEndereco" '+(e.semEndereco?"checked":"")+'> Entrega sem endereço</label><input class="field" id="editReferencia" placeholder="Endereço / referência" value="'+esc(e.referencia||"")+'"><label>Observação da entrega</label><textarea class="field" id="editObs" rows="2">'+esc(e.observacaoEntrega||"")+'</textarea><div class="section">PAGAMENTO DA COMPRA</div><label class="choice"><input type="radio" name="editPay" value="PAGO_ADIANTADO" '+((e.pagamentoInicial||"NAO_INFORMADO")==="PAGO_ADIANTADO"?"checked":"")+'> Pago adiantado</label><label class="choice"><input type="radio" name="editPay" value="NAO_PAGO" '+((e.pagamentoInicial||"NAO_INFORMADO")==="NAO_PAGO"?"checked":"")+'> Não pago</label><label class="choice"><input type="radio" name="editPay" value="NAO_INFORMADO" '+((e.pagamentoInicial||"NAO_INFORMADO")==="NAO_INFORMADO"?"checked":"")+'> Não informado</label><label>Valor da compra</label><input class="field" id="editValor" inputmode="decimal" placeholder="R$ 0,00" value="'+(e.valor==null?"":esc((e.valor/100).toFixed(2).replace(".",",")))+'"><p class="hint">Pagamento recebido, forma de pagamento, caixinha e observações finais serão preservados.</p><button class="primary wide" data-action="saveEdit" data-id="'+id+'">SALVAR ALTERAÇÕES</button><button class="wide" data-action="cancelEdit">CANCELAR</button></div>'}
function showFinishConfirm(extra=""){const old=$("#finishConfirm");if(old)old.remove();document.body.insertAdjacentHTML("beforeend",'<div class="confirm-overlay" id="finishConfirm" role="dialog" aria-modal="true" aria-labelledby="finishConfirmTitle"><div class="confirm-dialog"><h3 id="finishConfirmTitle">Finalizar entrega?</h3><p>Deseja realmente finalizar esta entrega? Depois de confirmar, ela será movida para Entregas Realizadas.</p>'+extra+'<div class="row"><button data-action="cancel-finish">CANCELAR</button><button class="primary" data-action="confirm-finish">OK</button></div></div></div>')}
function finalizeDelivery(){let e=items.find(x=>x.id===editing);if(!e||e.realizada)return;const choice=document.querySelector('[name=result]:checked'),prepaid=!choice,result=prepaid?"PAGO":choice.value;let tipText=result==="PAGO"?$("#tip").value.trim():"",tip=tipText?cents(tipText):0;if(tip===null){toast("Confira o valor da caixinha.");return}e.realizada=true;e.resultadoPagamento=result;e.formaPagamento=prepaid?"":result==="PAGO"?(document.querySelector('[name=method]:checked')?.value||"CARTAO"):"";e.caixinha=tip;e.observacaoFinal=$("#obs").value.trim();e.sync="PENDENTE";save();$("#finishConfirm")?.remove();editing=null;go("completed");toast("Entrega finalizada.")}
function finish(id){let e=items.find(x=>x.id===id);if(!e||e.realizada)return;
 // Já está pago: confirma direto, sem perguntar o pagamento.
 if(e.pagamentoInicial==="PAGO_ADIANTADO"){editing=id;showFinishConfirm('<p><b>'+esc(loc(e))+'</b><br>Pago adiantado</p><input class="field" id="tip" placeholder="Caixinha (opcional)" inputmode="decimal"><input class="field" id="obs" placeholder="Observação (opcional)">');return}
 page="finish";editing=id;$("#app").innerHTML=header("Finalizar Entrega","pending")+'<div class="panel"><b>'+esc(loc(e))+'</b><p>Valor da compra: <b>'+money(e.valor)+'</b></p>'+(e.observacaoEntrega?'<p><b>Observação:</b> '+esc(e.observacaoEntrega)+'</p>':'')+'<div class="section">RESULTADO DA ENTREGA</div><label class="choice"><input type="radio" name="result" value="PAGO" checked> Pago</label><label class="choice"><input type="radio" name="result" value="NAO_PAGO"> Não pago</label><div id="methodBox"><div class="section">FORMA DE PAGAMENTO</div><label class="choice"><input type="radio" name="method" value="DINHEIRO"> Dinheiro</label><label class="choice"><input type="radio" name="method" value="CARTAO" checked> Cartão</label></div><div id="tipBox"><div class="section">DETALHES DA FINALIZAÇÃO</div><label>Caixinha (opcional)</label><input class="field" id="tip" placeholder="R$ 0,00" inputmode="decimal"></div><label>Observação da finalização (opcional)</label><textarea class="field" id="obs" rows="3"></textarea><button class="primary wide" data-action="saveFinish">CONFIRMAR ENTREGA</button></div>';document.querySelectorAll('[name=result]').forEach(x=>x.onchange=()=>{const paid=document.querySelector('[name=result]:checked').value==="PAGO";$("#methodBox").classList.toggle("hidden",!paid);$("#tipBox").classList.toggle("hidden",!paid)})}
function myDay(){const remoteRate=items.find(e=>e.dia===today()&&Number(e.valorEntregaCentavos)>0)?.valorEntregaCentavos;if(remoteRate&&Number(remoteRate)!==ratePerDelivery){ratePerDelivery=Number(remoteRate);try{localStorage.setItem("sabor_real_valor_entrega_centavos",String(ratePerDelivery))}catch{}}let done=items.filter(e=>e.dia===today()&&e.realizada),tips=done.reduce((a,e)=>a+(Number(e.caixinha)||0),0),rate=done.length*ratePerDelivery,total=tips+rate;$("#app").innerHTML=header("Meu Dia")+'<div class="panel earnings-panel"><div class="row"><span>Caixinhas</span><b class="money">'+money(tips)+'</b></div><div class="row"><span>Valor por entrega</span><b class="money">'+(ratePerDelivery?money(ratePerDelivery):"—")+'</b></div><div class="row"><span>Entregas realizadas</span><b>'+done.length+'</b></div><div class="row"><span>Total das entregas</span><b class="money">'+money(rate)+'</b></div><hr style="border-color:var(--line)"><div class="row"><b>Total geral</b><b class="money" style="color:var(--green);font-size:23px">'+money(total)+'</b></div></div>'}
function sync(){const waiting=items.some(isPendingItem);const status=waiting?(navigator.onLine?"Aguardando envio ao banco de dados":"Aguardando conexão com a internet"):(firebaseConnected?"Sincronizado com o banco de dados":(navigator.onLine?"Conectando ao banco de dados":"Sem conexão com o banco de dados"));$("#app").innerHTML=header("Sincronização")+'<div class="panel sync-status-panel"><strong>'+status+'</strong></div>'}


let dailyWordTimer=null;
const DAILY_WORD_KEY="sabor_real_palavra_dia_v1";
const DAILY_WORD_POOL_KEY="sabor_real_palavra_pool_v1";
const DAILY_WORDS=[
 {text:"Deus tem planos de paz e esperança para sua vida.",reference:"Jeremias 29:11"},
 {text:"Entregue seus caminhos ao Senhor e confie nele.",reference:"Salmos 37:5"},
 {text:"Não tenha medo, Deus está com você.",reference:"Isaías 41:10"},
 {text:"Em Cristo, você encontra força para continuar.",reference:"Filipenses 4:13"},
 {text:"Confie no Senhor de todo o coração.",reference:"Provérbios 3:5-6"},
 {text:"O Senhor é seu pastor; nada lhe faltará.",reference:"Salmos 23:1"},
 {text:"Viva um dia de cada vez, confiando em Deus.",reference:"Mateus 6:34"},
 {text:"Deus trabalha em todas as coisas para o bem daqueles que o amam.",reference:"Romanos 8:28"},
 {text:"Deus é nosso refúgio e fortaleza.",reference:"Salmos 46:1"},
 {text:"As misericórdias do Senhor se renovam a cada manhã.",reference:"Lamentações 3:22-23"},
 {text:"Seja forte e corajoso, Deus está com você.",reference:"Josué 1:9"},
 {text:"O seu socorro vem do Senhor.",reference:"Salmos 121:2"},
 {text:"Jesus oferece descanso aos cansados.",reference:"Mateus 11:28"},
 {text:"A graça de Deus é suficiente para você.",reference:"2 Coríntios 12:9"},
 {text:"Deus ouve o clamor dos justos.",reference:"Salmos 34:17"},
 {text:"Quem espera no Senhor renova suas forças.",reference:"Isaías 40:31"},
 {text:"Alegre-se na esperança, seja paciente e perseverante na oração.",reference:"Romanos 12:12"},
 {text:"Entregue suas preocupações ao Senhor.",reference:"Salmos 55:22"},
 {text:"Lance sobre Deus toda a sua ansiedade.",reference:"1 Pedro 5:7"},
 {text:"Jesus oferece uma paz diferente da paz do mundo.",reference:"João 14:27"},
 {text:"O Senhor é sua luz e salvação; não tenha medo.",reference:"Salmos 27:1"},
 {text:"A fé é a certeza daquilo que esperamos.",reference:"Hebreus 11:1"},
 {text:"Deus vai adiante de você e não o abandonará.",reference:"Deuteronômio 31:8"},
 {text:"O choro pode durar uma noite, mas a alegria vem pela manhã.",reference:"Salmos 30:5"},
 {text:"Para Deus, todas as coisas são possíveis.",reference:"Mateus 19:26"},
 {text:"O Senhor é bom e conhece aqueles que nele confiam.",reference:"Naum 1:7"},
 {text:"Deus é seu refúgio e sua fortaleza.",reference:"Salmos 91:2"},
 {text:"Não desanime de fazer o bem; no tempo certo haverá colheita.",reference:"Gálatas 6:9"},
 {text:"Mesmo nas dificuldades, Deus estará com você.",reference:"Isaías 43:2"},
 {text:"Alegre-se, ore e seja grato em todas as circunstâncias.",reference:"1 Tessalonicenses 5:16-18"}
];
function dailyWordMarkup(v){return '<div class="daily-word-quote">“'+esc(v.text)+'”</div><div class="daily-word-ref">'+esc(v.reference)+'</div>'}
function shuffledDailyWordIndexes(){const indexes=DAILY_WORDS.map((_,i)=>i);for(let i=indexes.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[indexes[i],indexes[j]]=[indexes[j],indexes[i]]}return indexes}
function scheduleDailyWordRefresh(){if(dailyWordTimer)clearTimeout(dailyWordTimer);const now=new Date(),next=new Date(now.getFullYear(),now.getMonth(),now.getDate()+1);dailyWordTimer=setTimeout(()=>{dailyWordTimer=null;if(page==="home")loadDailyWord()},Math.max(1000,next.getTime()-now.getTime()+1000))}
function loadDailyWord(){const box=$("#dailyWord");if(!box)return;scheduleDailyWordRefresh();const date=today();let cached=null;try{cached=JSON.parse(localStorage.getItem(DAILY_WORD_KEY)||"null")}catch{}if(cached&&cached.date===date&&cached.text){box.innerHTML=dailyWordMarkup(cached);return}
 let poolState=null;try{poolState=JSON.parse(localStorage.getItem(DAILY_WORD_POOL_KEY)||"null")}catch{}
 let remaining=Array.isArray(poolState?.remaining)?poolState.remaining.filter((n,i,a)=>Number.isInteger(n)&&n>=0&&n<DAILY_WORDS.length&&a.indexOf(n)===i):[];
 if(!remaining.length)remaining=shuffledDailyWordIndexes();
 const selectedIndex=remaining.pop();
 const result={...DAILY_WORDS[selectedIndex],date,cycle:Number(poolState?.cycle)||1};
 try{localStorage.setItem(DAILY_WORD_POOL_KEY,JSON.stringify({remaining,cycle:result.cycle+(remaining.length===0?1:0)}));localStorage.setItem(DAILY_WORD_KEY,JSON.stringify(result))}catch{}
 box.innerHTML=dailyWordMarkup(result)}
function cloudModule(){return cloudModulePromise||(cloudModulePromise=import("./firebase-sync.js"))}
function scheduleSyncRetry(){if(syncRetryTimer||!navigator.onLine)return;const delay=Math.min(300000,3000*Math.pow(2,Math.min(syncRetryAttempt,6)));syncRetryAttempt++;syncRetryTimer=setTimeout(()=>{syncRetryTimer=null;syncPending()},delay)}
function scheduleCloudReconnect(){if(cloudRetryTimer||!navigator.onLine)return;const delay=Math.min(60000,2000*Math.pow(2,Math.min(cloudRetryAttempt++,5)));cloudRetryTimer=setTimeout(()=>{cloudRetryTimer=null;startCloudSync()},delay)}
const SENT_FIELDS=["dia","predio","bloco","apartamento","semEndereco","referencia","valor","pagamentoInicial","resultadoPagamento","formaPagamento","caixinha","observacaoFinal","observacaoEntrega","realizada"];
const isPendingItem=e=>e.sync!=="SINCRONIZADA";
const sentState=e=>JSON.stringify(SENT_FIELDS.map(k=>e[k]??null));
// Enviadas que ainda não apareceram em nenhuma lista completa do banco.
const justSent=new Set();
function adoptRemoteId(item,firestoreId){
  const oldId=item.id,newId=Number(firestoreId);
  item.firestoreId=String(firestoreId);item.id=newId;
  if(oldId===newId)return;
  // A tela aberta ainda aponta para o número provisório.
  if(editing===oldId)editing=newId;
  document.querySelectorAll('[data-id="'+oldId+'"]').forEach(el=>{el.dataset.id=String(newId)});
  document.querySelectorAll('[data-delivery-id="'+oldId+'"]').forEach(el=>{el.dataset.deliveryId=String(newId)});
}
async function syncPending(){if(syncBusy||!navigator.onLine||!db)return;syncBusy=true;try{const {sendDelivery}=await cloudModule();for(const item of [...items]){if(!isPendingItem(item)||!items.includes(item))continue;try{const sent=sentState(item);const firestoreId=await sendDelivery({...item,dataEntrega:item.dia||item.dataEntrega});adoptRemoteId(item,firestoreId);justSent.add(String(firestoreId));/* Mudou durante o envio: continua pendente e vai de novo. */if(sentState(item)===sent){item.sync="SINCRONIZADA";item.sincronizacao="SINCRONIZADA"}await persistOne(item);updateConnectionStatus()}catch(e){if(e?.code==="DELIVERY_DELETED"||e?.message==="DELIVERY_DELETED"){await removeLocalDelivery(item.localId);continue}console.warn("Sincronização pendente:",e);/* Sem conexão, para tudo; erro de uma entrega não segura as outras. */if(!navigator.onLine||["unavailable","deadline-exceeded"].includes(e?.code))break}}}finally{syncBusy=false;const pending=items.some(isPendingItem);if(pending)scheduleSyncRetry();else{syncRetryAttempt=0;clearTimeout(syncRetryTimer);syncRetryTimer=null}}}
function removeLocalDelivery(localId){
  if(!localId)return Promise.resolve();
  saveQueue=saveQueue.catch(()=>{}).then(()=>new Promise((resolve,reject)=>{
    if(!db){resolve();return}
    const tx=db.transaction(STORE,"readwrite");
    tx.objectStore(STORE).delete(localId);
    tx.oncomplete=()=>{
      items=items.filter(item=>item.localId!==localId);
      updateConnectionStatus();
      if(page!=="form"&&page!=="finish")render();
      resolve();
    };
    tx.onerror=()=>reject(tx.error||new Error("Falha ao remover entrega local."));
    tx.onabort=()=>reject(tx.error||new Error("Remoção local cancelada."));
  }));
  return saveQueue;
}
function removeRemoteDeliveries(remoteIds,fullSnapshot=false){
  const values=Array.isArray(remoteIds)?remoteIds:[remoteIds];
  // A lista pode ser de antes do último envio: só vale para o que já estava no banco nesta hora.
  if(fullSnapshot)values.forEach(id=>justSent.delete(String(id)));
  const removable=fullSnapshot?new Set(items.filter(e=>!isPendingItem(e)&&!justSent.has(String(e.firestoreId))).map(e=>String(e.localId))):null;
  const ids=new Set(values.filter(v=>v!=null).map(v=>typeof v==="object"?String(v.firestoreId||""):String(v)));
  const localIds=new Set(values.filter(v=>v&&typeof v==="object"&&v.pwaLocalId).map(v=>String(v.pwaLocalId)));
  saveQueue=saveQueue.catch(()=>{}).then(()=>new Promise((resolve,reject)=>{
    if(!db){resolve();return}
    const tx=db.transaction(STORE,"readwrite"),store=tx.objectStore(STORE),get=store.getAll();
    const removedLocalIds=[];
    get.onsuccess=()=>{
      for(const record of get.result||[]){
        const isPending=record.sync==="PENDENTE"||record.sincronizacao==="PENDENTE";
        const firestoreId=record.firestoreId==null?"":String(record.firestoreId);
        const recordId=String(record.id??"");
        const localId=String(record.localId??"");
        const matchesRemoteId=!!firestoreId&&ids.has(firestoreId);
        const matchesStoredId=ids.has(recordId);
        const shouldRemove=fullSnapshot
          ?(!isPending&&removable.has(localId)&&!ids.has(firestoreId||recordId))
          :(matchesRemoteId||matchesStoredId||localIds.has(localId));
        if(shouldRemove){
          store.delete(record.localId);
          removedLocalIds.push(record.localId);
        }
      }
    };
    get.onerror=()=>{try{tx.abort()}catch{}};
    tx.oncomplete=()=>{
      if(removedLocalIds.length){
        const removed=new Set(removedLocalIds);
        items=items.filter(item=>!removed.has(item.localId));
        updateConnectionStatus();
        if(page!=="form"&&page!=="finish")render();
      }
      resolve();
    };
    tx.onerror=()=>reject(tx.error||new Error("Falha ao reconciliar entregas removidas."));
    tx.onabort=()=>reject(tx.error||new Error("Reconciliação local cancelada."));
  }));
  return saveQueue;
}
function receiveRemoteRemoval(deletion){
  const payload=deletion&&typeof deletion==="object"?deletion:{firestoreId:String(deletion)};
  return removeRemoteDeliveries([payload],false).catch(e=>console.error("Falha ao remover entrega excluída remotamente:",e));
}
function reconcileRemoteSnapshot(remoteIds){
  return removeRemoteDeliveries(remoteIds,true).catch(e=>console.error("Falha ao reconciliar entregas com Firebase:",e));
}
function receiveRemote(remote){
 const updates=Array.isArray(remote)?remote:[remote];
 let changed=false,rateChanged=false;
 for(const entry of updates){
  if(!entry)continue;
  if(entry.tipoDocumento==="configuracao_entregador"){
   const configuredRate=Number(entry.valorEntregaCentavos);
   if(Number.isFinite(configuredRate)&&configuredRate>=0&&configuredRate!==ratePerDelivery){
    ratePerDelivery=configuredRate;rateChanged=true;
    try{localStorage.setItem("sabor_real_valor_entrega_centavos",String(ratePerDelivery))}catch{}
   }
   continue;
  }
  const remoteRate=Number(entry.valorEntregaCentavos||0);
  if((entry.dia||entry.dataEntrega)===today()&&remoteRate>0&&remoteRate!==ratePerDelivery){
   ratePerDelivery=remoteRate;rateChanged=true;
   try{localStorage.setItem("sabor_real_valor_entrega_centavos",String(ratePerDelivery))}catch{}
  }
  const existing=items.find(e=>String(e.firestoreId||"")===String(entry.firestoreId||"")||String(e.localId||"")===String(entry.localId||""));
  // O que o entregador fez e ainda não foi enviado vale mais que a cópia do banco.
  if(existing&&isPendingItem(existing)){
   if(!existing.firestoreId){adoptRemoteId(existing,entry.firestoreId);changed=true}
   continue;
  }
  const item={...entry,id:Number(entry.firestoreId),dia:entry.dia||entry.dataEntrega||"",sync:"SINCRONIZADA",sincronizacao:"SINCRONIZADA"};
  if(existing)Object.assign(existing,item,{localId:existing.localId||entry.localId});
  else items.push(item);
  changed=true;
 }
 if(changed)persistItems().then(()=>{updateConnectionStatus();if(page!=="form"&&page!=="finish")render()}).catch(e=>console.error("Falha ao salvar entregas recebidas:",e));
 else if(rateChanged&&page==="day")render();
}
async function startCloudSync(){if(!navigator.onLine||cloudConnectPromise)return cloudConnectPromise;cloudConnectPromise=(async()=>{try{const {connectFirebase}=await cloudModule();await connectFirebase({onRemote:receiveRemote,onRemoved:receiveRemoteRemoval,onSnapshotComplete:reconcileRemoteSnapshot,onStatus:msg=>{const text=String(msg||"");const el=$("#connectionStatus");if(el)el.setAttribute("aria-label",text);if(text.includes("Conectado ao Firebase")||text.includes("Firebase atualizado")){firebaseConnected=true;cloudRetryAttempt=0;if(cloudRetryTimer){clearTimeout(cloudRetryTimer);cloudRetryTimer=null}}else if(text.includes("Falha ao receber")||text.includes("indisponível")){firebaseConnected=false;scheduleCloudReconnect()}updateConnectionStatus()}});firebaseConnected=true;cloudRetryAttempt=0;if(cloudRetryTimer){clearTimeout(cloudRetryTimer);cloudRetryTimer=null}updateConnectionStatus();await syncPending()}catch(e){firebaseConnected=false;updateConnectionStatus();console.warn("Firebase indisponível:",e);scheduleCloudReconnect()}finally{cloudConnectPromise=null}})();return cloudConnectPromise}

function render(){if(page==="form"){if(editing)editEntry(editing);else form()}else if(page==="finish"){if(editing)finish(editing)}else if(page==="home")home();else if(page==="pending")list(false);else if(page==="completed")list(true);else if(page==="day")myDay();else if(page==="sync")sync();else if(page==="settings")settings()}
function go(p){page=p;query="";$("#drawer").classList.remove("open");render()}
document.addEventListener("click",ev=>{const p=ev.target.closest("[data-page]");if(p){go(p.dataset.page);return}const b=ev.target.closest("[data-action]");if(!b)return;const act=b.dataset.action,id=Number(b.dataset.id);
if(act==="new"){startNew();return}if(act==="toggle-reorder"){reorderMode=!reorderMode;if(reorderMode)query="";list(false);return;}if(act==="move-up"){moveCard(id,-1);return}if(act==="move-down"){moveCard(id,1);return}if(act==="cancel-finish"){$("#finishConfirm")?.remove();if(page!=="finish")editing=null;return}if(act==="confirm-finish"){finalizeDelivery();return}if(act==="cancelEdit"){editing=null;go("pending");return}if(act==="saveEdit"){const e=items.find(x=>x.id===Number(b.dataset.id));if(!e||e.realizada)return;const semEnd=$("#editSemEndereco").checked,semBl=$("#editSemBloco").checked,letras=$("#editLetras").checked,pred=$("#editPredio").value.trim(),bloco=$("#editBloco").value.trim(),apto=$("#editApto").value.trim(),ref=$("#editReferencia").value.trim();if(semEnd?!ref:(!pred||!apto||(!semBl&&!bloco))){toast("Preencha o endereço corretamente.");return}if(!semEnd&&(!/^\d+$/.test(pred)||! /^\d+$/.test(apto)||(!semBl&&!letras&&!/^\d+$/.test(bloco)))){toast("Confira os números do endereço.");return}const valText=$("#editValor").value.trim(),val=valText?cents(valText):null;if(valText&&val===null){toast("Confira o valor da compra.");return}Object.assign(e,{predio:pred,bloco,apartamento:apto,semBloco:semBl,letras,semEndereco:semEnd,referencia:ref,observacaoEntrega:$("#editObs").value.trim(),pagamentoInicial:document.querySelector('[name=editPay]:checked').value,valor:val,sync:"PENDENTE"});save();editing=null;go("pending");toast("Entrega atualizada. Os dados de pagamento e finalização foram mantidos.");return}if(act==="whatsapp"){const phone=getPhone();if(window.NativeWhatsApp?.openWhatsApp)window.NativeWhatsApp.openWhatsApp(phone);else window.location.href="https://wa.me/"+phone;return}if(act==="savePhone"){const n=$("#whatsNumber").value.replace(/[^0-9]/g,"");if(!n.startsWith("55")||n.length<12||n.length>13){toast("Informe 55, DDD e número corretamente.");return}localStorage.setItem(PHONE_KEY,n);toast("Número salvo.");go("home")}
if(act==="backStep"){if(step>1){step--;form()}else go(editing?"pending":"home")}
if(act==="step1"){draft.predio=$("#predio").value.trim();draft.bloco=$("#bloco").value.trim();draft.apartamento=$("#apto").value.trim();draft.semBloco=$("#semBloco").checked;draft.letras=$("#letras").checked;draft.semEndereco=$("#semEndereco").checked;draft.referencia=$("#referencia").value.trim();draft.observacaoEntrega=$("#obsEnt").value.trim();if(draft.semEndereco?!draft.referencia:(!draft.predio||!draft.apartamento||(!draft.semBloco&&!draft.bloco))){toast(draft.semEndereco?"Informe a referência.":"Preencha prédio, apartamento e bloco (ou marque sem bloco).");return}if(!draft.semEndereco&&(!/^\d+$/.test(draft.predio)||!/^\d+$/.test(draft.apartamento)||(!draft.semBloco&&!draft.letras&&!/^\d+$/.test(draft.bloco)))){toast("Confira os números do endereço.");return}step=2;form()}
if(act==="step2"){draft.pagamentoInicial=document.querySelector('[name=pay]:checked').value;draft.valorTexto=$("#valor").value;draft.valor=cents(draft.valorTexto);if(draft.pagamentoInicial==="NAO_PAGO"&&draft.valor==null){toast("Informe um valor válido para a compra.");return}if(draft.valorTexto.trim()&&draft.valor==null){toast("Valor inválido.");return}step=3;form()}
if(act==="confirm"){if(editing){let e=items.find(x=>x.id===editing);Object.assign(e,draft,{sync:"PENDENTE"})}else items.push({...draft,valorEntregaCentavos:ratePerDelivery,id:nextLocalId(),ordem:Math.max(0,...items.filter(x=>!x.realizada).map(x=>Number(x.ordem)||x.id))+1,realizada:false,resultadoPagamento:"",formaPagamento:"",caixinha:0,observacao:"",sync:"PENDENTE"});save();editing=null;go("pending");toast("Entrega registrada.")}
if(act==="edit"){editEntry(id);return}if(act==="delete"){toast("Exclusão não disponível.");return}

if(act==="finish")finish(id);
if(act==="saveFinish"){showFinishConfirm()}
if(act==="clearSearch"){query="";render()}
if(act==="detail"){const e=items.find(x=>x.id===id);if(!e)return;$("#app").innerHTML=header("Detalhes da Entrega","completed")+'<div class="panel"><b>'+esc(loc(e))+'</b><p>Valor da compra: '+money(e.valor)+'</p><p><b>Observação inicial</b><br>'+esc(e.observacaoEntrega||"Nenhuma observação")+'</p><p>Resultado: '+esc(e.resultadoPagamento||"—")+'</p><p>Forma: '+esc(e.formaPagamento||"—")+'</p><p>Caixinha: '+money(e.caixinha||0)+'</p><p><b>Observação final</b><br>'+esc(e.observacaoFinal||"Nenhuma observação")+'</p></div>'}
});
document.addEventListener("input",ev=>{if(ev.target.id==="search"){query=ev.target.value;const pos=ev.target.selectionStart;list(page==="completed");const n=$("#search");n.focus();n.setSelectionRange(pos,pos)}});
document.addEventListener("change",ev=>{if(ev.target.id==="letras"){const bloco=$("#bloco");if(bloco)bloco.setAttribute("inputmode",ev.target.checked?"text":"numeric")}if(ev.target.id==="semEndereco"){const no=ev.target.checked;$("#referencia").classList.toggle("hidden",!no);$("#predio").disabled=no;$("#bloco").disabled=no||$("#semBloco").checked;$("#apto").disabled=no;$("#semBloco").disabled=no;$("#letras").disabled=no}if(ev.target.id==="semBloco"){const checked=ev.target.checked;$("#bloco").disabled=checked||$("#semEndereco").checked;$("#bloco").placeholder=checked?"Sem bloco":"Bloco *";if(checked)$("#bloco").value="";}});
$("#menu").onclick=()=>$("#drawer").classList.add("open");$("#closeDrawer").onclick=()=>$("#drawer").classList.remove("open");$("#drawer").onclick=e=>{if(e.target===$("#drawer"))$("#drawer").classList.remove("open")};
window.addEventListener("online",()=>{updateConnectionStatus();startCloudSync();syncPending()});window.addEventListener("offline",()=>{firebaseConnected=false;updateConnectionStatus()});document.addEventListener("visibilitychange",()=>{if(!document.hidden){if(lastRenderedDay!==today()){lastRenderedDay=today();query="";render()}updateConnectionStatus();if(navigator.onLine){startCloudSync();syncPending()}}});setInterval(()=>{const current=today();if(current!==lastRenderedDay){lastRenderedDay=current;query="";render()}},15000);
(async()=>{try{await load();updateConnectionStatus();render();startCloudSync();if("serviceWorker"in navigator)navigator.serviceWorker.register("./sw.js").catch(e=>console.warn("Service worker:",e))}catch(e){console.error(e);toast("Falha ao abrir o banco local: "+e.message)}})();
})();
