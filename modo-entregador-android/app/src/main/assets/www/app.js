(()=>{"use strict";
const DB_NAME="modo-entregador-local",DB_VERSION=2,STORE="entregas",META="meta";
let db,view="pending",editing=null,finishing=null,draftTimer=null,searchQuery="",reorderMode=false,reviewPending=null;
const $=s=>document.querySelector(s);
const cents=v=>{if(v==null||String(v).trim()==="")return null;let raw=String(v).trim().replace(/R\\$\\s?/i,"").replace(/\\s/g,"");if(raw.includes(","))raw=raw.replace(/\\./g,"").replace(",",".");const n=Number(raw);return Number.isFinite(n)&&n>=0?Math.round(n*100):null};
const money=v=>v==null?"Não informado":(v/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-")};
function openDB(){return new Promise((resolve,reject)=>{const r=indexedDB.open(DB_NAME,DB_VERSION);r.onupgradeneeded=()=>{const d=r.result;if(!d.objectStoreNames.contains(STORE)){const s=d.createObjectStore(STORE,{keyPath:"localId"});s.createIndex("realizada","realizada");s.createIndex("criadoEm","criadoEm")}if(!d.objectStoreNames.contains(META))d.createObjectStore(META,{keyPath:"key"})};r.onsuccess=()=>{r.result.onversionchange=()=>r.result.close();resolve(r.result)};r.onerror=()=>reject(r.error);r.onblocked=()=>reject(new Error("Feche outras abas do Modo Entregador para atualizar o banco."))})}
function requestResult(store,mode,operation){return new Promise((resolve,reject)=>{const t=db.transaction(store,mode),s=t.objectStore(store);let result;let req;try{req=operation(s)}catch(e){reject(e);return}if(req){req.onsuccess=()=>{result=req.result};req.onerror=()=>reject(req.error)}t.oncomplete=()=>resolve(result);t.onerror=()=>reject(t.error||new Error("Falha na transação local."));t.onabort=()=>reject(t.error||new Error("Gravação local cancelada."))})}
const all=()=>requestResult(STORE,"readonly",s=>s.getAll());
const put=item=>requestResult(STORE,"readwrite",s=>s.put(item));
const get=id=>requestResult(STORE,"readonly",s=>s.get(id));
const metaGet=key=>requestResult(META,"readonly",s=>s.get(key));
const metaPut=item=>requestResult(META,"readwrite",s=>s.put(item));
const metaDelete=key=>requestResult(META,"readwrite",s=>s.delete(key));
function toast(msg){const el=$("#toast");el.textContent=msg;el.classList.add("show");setTimeout(()=>el.classList.remove("show"),2600)}
function formReset(){clearTimeout(draftTimer);editing=null;$("#deliveryForm").reset();syncAddressControls();$("#formPanel").classList.add("hidden");$("#reviewPanel").classList.add("hidden");$("#formTitle").textContent="Nova entrega";metaDelete("deliveryDraft").catch(()=>{})}
function parseForm(f){const d=Object.fromEntries(new FormData(f));const semBloco=f.semBloco.checked,semEndereco=f.semEndereco.checked,letras=f.letras.checked;const predio=String(d.predio||"").trim(),bloco=String(d.bloco||"").trim(),apartamento=String(d.apartamento||"").trim(),referencia=String(d.referencia||"").trim();if(semEndereco?!referencia:(!predio||!apartamento||(!semBloco&&!bloco)))throw Error(semEndereco?"Informe a referência do endereço.":"Preencha prédio, apartamento e bloco (ou marque sem bloco).");if(!semEndereco&&(!/^\\d+$/.test(predio)||!/^\\d+$/.test(apartamento)||(!semBloco&&!letras&&!/^\\d+$/.test(bloco))))throw Error("Confira os números do endereço.");const valor=cents(d.valor);if(String(d.valor||"").trim()&&valor===null)throw Error("Valor da compra inválido.");if(d.pagamentoInicial==="NAO_PAGO"&&valor===null)throw Error("Informe o valor da compra.");return {predio,bloco,apartamento,semBloco,semEndereco,letras,referencia,observacaoEntrega:String(d.observacaoEntrega||"").trim(),pagamentoInicial:d.pagamentoInicial,valor}}
function fillForm(f,d){for(const [k,v] of Object.entries(d||{})){if(!f.elements[k])continue;if(f.elements[k].type==="checkbox")f.elements[k].checked=!!v;else f.elements[k].value=v??""}syncAddressControls()}
function scheduleDraft(){clearTimeout(draftTimer);draftTimer=setTimeout(async()=>{try{const f=$("#deliveryForm"),draft={key:"deliveryDraft",form:Object.fromEntries(new FormData(f)),checks:{semBloco:f.elements.semBloco.checked,semEndereco:f.elements.semEndereco.checked,letras:f.elements.letras.checked},editing,updatedAt:new Date().toISOString()};await metaPut(draft);$("#draftStatus").textContent="Rascunho salvo neste aparelho"}catch(e){$("#draftStatus").textContent="Não foi possível salvar o rascunho";console.error(e)}},350)}
async function restoreDraft(){const d=await metaGet("deliveryDraft");if(!d)return;fillForm($("#deliveryForm"),{...d.form,...d.checks});editing=d.editing||null;$("#formTitle").textContent=editing?"Editar entrega (rascunho recuperado)":"Rascunho recuperado";$("#formPanel").classList.remove("hidden");$("#draftStatus").textContent="Rascunho recuperado automaticamente";toast("Recuperamos o preenchimento que estava em andamento.") }
function openNew(){editing=null;$("#deliveryForm").reset();syncAddressControls();$("#formTitle").textContent="Nova entrega";$("#formPanel").classList.remove("hidden");$("#finishPanel").classList.add("hidden");scheduleDraft();$("#formPanel").scrollIntoView({behavior:"smooth",block:"start"})}
async function edit(id){const e=await get(id);if(!e||e.realizada)return;editing=id;const f=$("#deliveryForm");fillForm(f,{...e,valor:e.valor==null?"":(e.valor/100).toFixed(2).replace(".",",")});$("#formTitle").textContent="Editar entrega";$("#formPanel").classList.remove("hidden");$("#finishPanel").classList.add("hidden");$("#reviewPanel").classList.add("hidden");$("#formPanel").scrollIntoView({behavior:"smooth"});scheduleDraft()}
async function finish(id){finishing=id;$("#finishForm").reset();$("#finishPanel").classList.remove("hidden");$("#formPanel").classList.add("hidden");$("#finishPanel").scrollIntoView({behavior:"smooth"})}
async function render(){
 const items=await all(),pending=items.filter(x=>!x.realizada),done=items.filter(x=>x.realizada),dayDone=done.filter(x=>x.dataConclusao===today());
 $("#pendingCount").textContent=pending.length;$("#doneCount").textContent=dayDone.length;
 $("#listTitle").textContent=view==="pending"?"Entregas pendentes":view==="done"?"Entregas realizadas":"Meu Dia";
 $("#newDelivery").classList.toggle("hidden",view!=="pending");
 if(view==="day"){const tips=dayDone.reduce((a,e)=>a+(Number(e.caixinha)||0),0),fee=dayDone.length*800;$("#deliveryList").innerHTML='<section class="panel earnings"><h3>Resumo de hoje</h3><p>Caixinhas: <b>'+money(tips)+'</b></p><p>Valor por entrega: <b>'+money(800)+'</b></p><p>Entregas realizadas: <b>'+dayDone.length+'</b></p><hr><h2>Total geral: '+money(tips+fee)+'</h2></section>';return}
 let arr=(view==="pending"?pending:done).filter(e=>[e.semEndereco?e.referencia:[e.predio,e.bloco,e.apartamento].filter(Boolean).join(" "),e.observacaoEntrega,e.observacaoFinal].join(" ").toLowerCase().includes(searchQuery.toLowerCase()));
 arr.sort((a,b)=>(a.ordem||0)-(b.ordem||0)||a.criadoEm.localeCompare(b.criadoEm));
 const toolbar='<div class="toolbar"><input id="deliverySearch" placeholder="Buscar endereço ou observação" value="'+esc(searchQuery)+'"><button type="button" id="clearSearch" class="secondary">Limpar</button>'+(view==="pending"?'<button type="button" id="toggleReorder" class="secondary">'+(reorderMode?"Concluir ordem":"Reordenar")+'</button>':"")+'</div>';
 $("#deliveryList").innerHTML=toolbar+(arr.length?arr.map((e,i)=>{const place=e.semEndereco?e.referencia:[e.predio,e.semBloco?"":e.bloco,e.apartamento].filter(Boolean).join(" · ");return '<article class="delivery '+(e.realizada?"done":"")+'"><strong>'+esc(place)+'</strong><div class="meta">Compra: '+money(e.valor)+' · '+esc(e.pagamentoInicial||"NAO_INFORMADO")+(e.observacaoEntrega?"<br>Obs.: "+esc(e.observacaoEntrega):"")+(e.realizada?"<br>Resultado: "+esc(e.resultadoPagamento)+" · "+esc(e.formaPagamento||"—")+" · Caixinha: "+money(e.caixinha):"")+(e.realizada&&e.observacaoFinal?"<br>Obs. final: "+esc(e.observacaoFinal):"")+'</div><div class="actions">'+(reorderMode&&!e.realizada?'<button data-act="up" data-id="'+e.localId+'" '+(i===0?"disabled":"")+'>↑</button><button data-act="down" data-id="'+e.localId+'" '+(i===arr.length-1?"disabled":"")+'>↓</button>':"")+(e.realizada?'<button data-act="details" data-id="'+e.localId+'" class="secondary">Detalhes</button>':'<button data-act="edit" data-id="'+e.localId+'" class="secondary">Editar</button><button data-act="finish" data-id="'+e.localId+'" class="primary">Finalizar</button>')+'</div></article>'}).join(""):'<div class="empty">Nenhuma entrega '+(view==="pending"?"pendente":"realizada")+'.</div>');
 const search=$("#deliverySearch");if(search)search.addEventListener("input",()=>{searchQuery=search.value;const pos=search.selectionStart;render().then(()=>{const n=$("#deliverySearch");if(n){n.focus();n.setSelectionRange(pos,pos)}})});
 const clear=$("#clearSearch");if(clear)clear.onclick=()=>{searchQuery="";render()};
 const reorder=$("#toggleReorder");if(reorder)reorder.onclick=()=>{reorderMode=!reorderMode;render()};
}
$("#deliveryForm").addEventListener("input",scheduleDraft);$("#deliveryForm").addEventListener("change",scheduleDraft);
async function saveReviewedDelivery(){if(!reviewPending)return;try{await put(reviewPending);await metaDelete("deliveryDraft");reviewPending=null;editing=null;$("#draftStatus").textContent="";$("#deliveryForm").reset();$("#formPanel").classList.add("hidden");$("#reviewPanel").classList.add("hidden");syncAddressControls();await render();syncPending();toast("Entrega salva neste aparelho.")}catch(e){toast("Falha ao salvar: "+e.message)}}
$("#deliveryForm").addEventListener("submit",async ev=>{ev.preventDefault();try{const data=parseForm(ev.currentTarget),old=editing?await get(editing):null;reviewPending={...(old||{}),...data,localId:old?.localId||crypto.randomUUID(),firestoreId:old?.firestoreId??null,realizada:old?.realizada??false,resultadoPagamento:old?.resultadoPagamento||"",formaPagamento:old?.formaPagamento||"",caixinha:old?.caixinha||0,observacaoFinal:old?.observacaoFinal||"",sincronizacao:"PENDENTE",criadoEm:old?.criadoEm||new Date().toISOString(),atualizadoEm:new Date().toISOString(),dataEntrega:old?.dataEntrega||today()};const place=data.semEndereco?data.referencia:[data.predio,data.semBloco?"":data.bloco,data.apartamento].filter(Boolean).join(" · ");$("#reviewContent").innerHTML="<p><b>Endereço:</b> "+esc(place)+"</p><p><b>Observação:</b> "+esc(data.observacaoEntrega||"Nenhuma")+"</p><p><b>Pagamento:</b> "+esc(data.pagamentoInicial)+"</p><p><b>Valor:</b> "+money(data.valor)+"</p>";$("#formPanel").classList.add("hidden");$("#reviewPanel").classList.remove("hidden")}catch(e){toast(e.message)}});
$("#confirmReview").addEventListener("click",saveReviewedDelivery);
$("#backReview").addEventListener("click",()=>{$("#reviewPanel").classList.add("hidden");$("#formPanel").classList.remove("hidden");reviewPending=null});
$("#finishForm").addEventListener("submit",async ev=>{ev.preventDefault();try{const f=ev.currentTarget,d=Object.fromEntries(new FormData(f)),caixinha=cents(d.caixinha);if(String(d.caixinha||"").trim()&&caixinha===null)throw Error("Confira o valor da caixinha.");const e=await get(finishing);if(!e)return;e.realizada=true;e.resultadoPagamento=d.resultadoPagamento;e.formaPagamento=d.resultadoPagamento==="PAGO"?d.formaPagamento:"";e.caixinha=d.resultadoPagamento==="PAGO"?(caixinha||0):0;e.observacaoFinal=String(d.observacaoFinal||"").trim();e.dataConclusao=today();e.atualizadoEm=new Date().toISOString();e.sincronizacao="PENDENTE";await put(e);finishing=null;syncPending();$("#finishPanel").classList.add("hidden");await render();toast("Entrega finalizada e salva.")}catch(e){toast(e.message)}});
$("#newDelivery").onclick=openNew;$("#cancelForm").onclick=formReset;$("#cancelFinish").onclick=()=>{$("#finishPanel").classList.add("hidden");finishing=null};document.querySelectorAll("[data-view]").forEach(b=>b.onclick=()=>{view=b.dataset.view;document.querySelectorAll("[data-view]").forEach(x=>x.classList.toggle("active",x===b));formReset();$("#finishPanel").classList.add("hidden");$("#reviewPanel").classList.add("hidden");render()});
$("#deliveryList").addEventListener("click",async ev=>{const b=ev.target.closest("[data-act]");if(!b)return;const id=b.dataset.id,act=b.dataset.act;if(act==="edit")edit(id);if(act==="finish")finish(id);if(act==="details"){const e=await get(id);toast("Observação final: "+(e.observacaoFinal||"Nenhuma"))}if(act==="up"||act==="down"){const items=await all(),pending=items.filter(x=>!x.realizada).sort((a,b)=>(a.ordem||0)-(b.ordem||0)||a.criadoEm.localeCompare(b.criadoEm)),i=pending.findIndex(x=>x.localId===id),j=i+(act==="up"?-1:1);if(i<0||j<0||j>=pending.length)return;[pending[i],pending[j]]=[pending[j],pending[i]];for(let n=0;n<pending.length;n++){pending[n].ordem=n+1;await put(pending[n])}await render()}});
const addressForm=$("#deliveryForm");function syncAddressControls(){const off=addressForm.elements.semEndereco.checked,noBlock=addressForm.elements.semBloco.checked;for(const name of ["predio","apartamento"])addressForm.elements[name].disabled=off;addressForm.elements.semBloco.disabled=off;addressForm.elements.letras.disabled=off;addressForm.elements.bloco.disabled=off||noBlock;addressForm.elements.bloco.inputMode=addressForm.elements.letras.checked?"text":"numeric";addressForm.elements.referencia.required=off}addressForm.elements.semEndereco.addEventListener("change",syncAddressControls);addressForm.elements.letras.addEventListener("change",syncAddressControls);addressForm.elements.semBloco.addEventListener("change",()=>{if(addressForm.elements.semBloco.checked)addressForm.elements.bloco.value="";syncAddressControls()});
async function storageProtection(){try{if(navigator.storage?.persist){const already=await navigator.storage.persisted();const granted=already||await navigator.storage.persist();$("#storageStatus").textContent=granted?"Armazenamento protegido contra limpeza automática":"Armazenamento local ativo (proteção extra não concedida)"}else $("#storageStatus").textContent="Armazenamento local ativo; proteção persistente indisponível neste navegador";if(navigator.storage?.estimate){const e=await navigator.storage.estimate();const used=e.usage||0;$("#storageUsage").textContent="Uso local: "+(used/1048576).toFixed(1)+" MB"}}catch(e){$("#storageStatus").textContent="Armazenamento local ativo; não foi possível confirmar proteção extra"}}
let remoteQueue=Promise.resolve();
function receiveRemote(remote){
 remoteQueue=remoteQueue.then(async()=>{
  const items=await all();
  const existing=items.find(x=>x.firestoreId===remote.firestoreId||x.localId===remote.localId);
  if(existing){
   // A alteração local pendente sempre vence até ser confirmada na nuvem.
   if(existing.sincronizacao==="PENDENTE")return;
   await put({...existing,...remote,localId:existing.localId,sincronizacao:"SINCRONIZADA"});
  }else await put(remote);
  await render();
 }).catch(error=>{console.error("Falha ao aplicar entrega remota:",error);$("#firebaseStatus").textContent="Falha ao atualizar dados recebidos";});
}
let syncBusy=false,syncRetryTimer=null,syncRetryAttempt=0;
let cloudModulePromise;
function scheduleSyncRetry(){
 if(syncRetryTimer||!navigator.onLine)return;
 const delay=Math.min(300000,5000*Math.pow(2,Math.min(syncRetryAttempt,6)));
 syncRetryAttempt++;
 syncRetryTimer=setTimeout(()=>{syncRetryTimer=null;syncPending()},delay);
}
function cloudModule(){return cloudModulePromise||(cloudModulePromise=import("./firebase-sync.js"))}
async function syncPending(){
 if(syncBusy||!navigator.onLine)return;
 syncBusy=true;
 try{
  const items=await all();
  for(const item of items){
   if(item.sincronizacao!=="PENDENTE")continue;
   try{
    const {sendDelivery}=await cloudModule();const firestoreId=await sendDelivery(item);
    item.firestoreId=firestoreId;
    item.sincronizacao="SINCRONIZADA";
    item.atualizadoEm=new Date().toISOString();
    await put(item);
    $("#firebaseStatus").textContent="Entregas sincronizadas";
   }catch(e){
    $("#firebaseStatus").textContent="Aguardando sincronização: "+(e.message||"erro").slice(0,90);
    break;
   }
  }
 }finally{
  syncBusy=false;
  const remaining=(await all()).some(item=>item.sincronizacao==="PENDENTE");
  if(remaining)scheduleSyncRetry();else{syncRetryAttempt=0;clearTimeout(syncRetryTimer);syncRetryTimer=null}
 }
}
async function startCloudSync(){
 try{
  const {connectFirebase}=await cloudModule();
  await connectFirebase({onRemote:receiveRemote,onStatus:msg=>{$("#firebaseStatus").textContent=msg}});
  await syncPending();
 }catch(e){console.warn("Firebase:",e)}
}
function network(){const online=navigator.onLine;$("#network").textContent=online?"● Online":"● Offline";$("#network").style.color=online?"var(--green)":"#ff8888"}
window.addEventListener("online",()=>{network();startCloudSync()});window.addEventListener("offline",network);
window.addEventListener("beforeunload",()=>{if($("#formPanel")&&!$("#formPanel").classList.contains("hidden"))scheduleDraft()});
(async()=>{try{if(!("indexedDB"in window))throw Error("IndexedDB não disponível");db=await openDB();await storageProtection();await restoreDraft();await render();network();startCloudSync();if("serviceWorker"in navigator)navigator.serviceWorker.register("./sw.js").catch(e=>console.warn("Service worker:",e))}catch(e){toast("Não foi possível abrir o banco local: "+e.message);console.error(e)}})();
})();