import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { getAuth, signInAnonymously } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { initializeAppCheck, CustomProvider } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app-check.js";
import { getFirestore, collection, doc, onSnapshot, query, where, getDocs, runTransaction, serverTimestamp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyAniT2jFCHtCXfKVmBuLN2rVXMLlMQzAJI",
  authDomain: "sistema-de-entregas-bb409.firebaseapp.com",
  projectId: "sistema-de-entregas-bb409",
  storageBucket: "sistema-de-entregas-bb409.firebasestorage.app",
  messagingSenderId: "751451086790",
  appId: "1:751451086790:web:42bcb80f26758f04d95cc7"
};
let firestore, readyPromise, unsubscribe, appCheckInitialized=false;

export function connectFirebase({onRemote,onRemoved,onSnapshotComplete,onStatus}) {
  if (readyPromise) return readyPromise;
  readyPromise=(async()=>{
    try {
      const app=initializeApp(firebaseConfig,"modo-entregador");
      // O APK Android fornece tokens reais do SDK nativo Play Integrity.
      // O PWA no navegador mantém o fluxo web atual, sem ponte nativa.
      if (window.NativeAppCheck?.getToken && !appCheckInitialized) {
        const pending = new Map();
        window.__nativeAppCheckResolve = (id, token, expireTimeMillis, error) => {
          const entry = pending.get(id);
          if (!entry) return;
          pending.delete(id);
          if (error) entry.reject(new Error(error));
          else entry.resolve({ token, expireTimeMillis });
        };
        let sequence = 0;
        initializeAppCheck(app, {
          provider: new CustomProvider({
            getToken: () => new Promise((resolve, reject) => {
              const id = "appcheck_" + (++sequence) + "_" + Date.now();
              pending.set(id, { resolve, reject });
              window.NativeAppCheck.getToken(id);
            })
          }),
          isTokenAutoRefreshEnabled: true
        });
        appCheckInitialized=true;
      }
      const auth=getAuth(app);
      firestore=getFirestore(app);
      await signInAnonymously(auth);
      onStatus?.("Conectado ao Firebase");
      const ref=collection(firestore,"entregas");
      unsubscribe=onSnapshot(ref,{includeMetadataChanges:true},snapshot=>{
        const remoteItems=[];
        snapshot.docChanges().forEach(change=>{
          const d=change.doc, v=d.data();
          if(v.tipoDocumento==="exclusao_entrega"){
            if(change.type!=="removed")onRemoved?.({
              firestoreId:String(v.firestoreId||d.id.replace(/^__excluida__/,"")),
              pwaLocalId:v.pwaLocalId||null
            });
            return;
          }
          if(d.id==="__config_entregador__"||v.tipoDocumento==="configuracao_entregador"){
            if(change.type!=="removed")remoteItems.push({tipoDocumento:"configuracao_entregador",firestoreId:d.id,valorEntregaCentavos:v.valorEntregaCentavos??0});
            return;
          }
          const id=Number(d.id);
          if(!Number.isSafeInteger(id)||id===0)return;
          if(change.type==="removed"){
            onRemoved?.({firestoreId:d.id,pwaLocalId:v.pwaLocalId||null});
            return;
          }
          remoteItems.push({firestoreId:d.id,dia:v.dia||"",dataEntrega:v.dia||"",valorEntregaCentavos:v.valorEntregaCentavos??null,predio:v.predio||"",bloco:v.bloco||"",apartamento:v.apartamento||"",semEndereco:!!v.semEndereco,referencia:v.enderecoReferencia||"",valor:v.valorCompraCentavos??null,pagamentoInicial:v.pagamentoInicial||"NAO_INFORMADO",resultadoPagamento:v.resultadoPagamento||"",formaPagamento:v.formaPagamento||"",caixinha:v.caixinhaCentavos||0,observacaoEntrega:v.observacaoEntrega||"",observacaoFinal:v.observacao||"",realizada:!!v.realizada,dataConclusao:v.realizada?(v.atualizadoEm?.toDate?.().toISOString().slice(0,10)||v.dia||""):"",sincronizacao:"SINCRONIZADA",atualizadoEm:v.atualizadoEm?.toDate?.().toISOString()||"",criadoEm:v.criadoEm?.toDate?.().toISOString()||"",localId:v.pwaLocalId||"firestore:"+d.id});
        });
        if(remoteItems.length)onRemote?.(remoteItems);
        // Só reconciliar quando o Firestore confirmar um snapshot completo do servidor.
        // Snapshots vindos apenas do cache/offline nunca podem apagar dados locais.
        if(!snapshot.metadata.fromCache){
          const remoteIds=snapshot.docs.filter(d=>{
            const v=d.data(), id=Number(d.id);
            return d.id!=="__config_entregador__"&&v.tipoDocumento!=="configuracao_entregador"&&Number.isSafeInteger(id)&&id!==0;
          }).map(d=>d.id);
          onSnapshotComplete?.(remoteIds);
        }
        onStatus?.("Firebase atualizado");
      },error=>{unsubscribe?.();unsubscribe=null;readyPromise=null;onStatus?.("Falha ao receber: "+(error.message||"erro").slice(0,110));});
      return true;
    } catch(e) {
      readyPromise=null;
      onStatus?.("Firebase indisponível: "+(e.message||"erro").slice(0,110));
      throw e;
    }
  })();
  return readyPromise;
}

function candidateId(){return String(-1-Math.floor(Math.random()*8000000000000000))}
export async function sendDelivery(item) {
  if(!firestore)throw new Error("Firebase ainda não conectado.");
  let id=item.firestoreId||null,saved=false,lastError;
  const deliveries=collection(firestore,"entregas");
  // Firestore Web SDK não permite tx.get(query). Procura a entrega existente
  // antes da transação e, dentro dela, lê apenas a referência do documento.
  if(!id&&item.localId){
    const identitySnap=await getDocs(query(deliveries,where("pwaLocalId","==",item.localId)));
    const identityDocs=identitySnap.docs;
    const deletedIdentity=identityDocs.find(s=>s.data().tipoDocumento==="exclusao_entrega");
    if(deletedIdentity){const deleted=new Error("DELIVERY_DELETED");deleted.code="DELIVERY_DELETED";throw deleted;}
    const liveIdentity=identityDocs.find(s=>s.data().tipoDocumento!=="exclusao_entrega");
    if(liveIdentity)id=liveIdentity.id;
  }
  for(let attempt=0;attempt<8&&!saved;attempt++){
    const candidate=id||candidateId();
    const data={
      dia:item.dataEntrega||item.dia||"",
      ...(Number(item.valorEntregaCentavos)>0?{valorEntregaCentavos:Number(item.valorEntregaCentavos)}:{}),
      predio:item.predio||"",bloco:item.bloco||"",apartamento:item.apartamento||"",
      semEndereco:!!item.semEndereco,enderecoReferencia:item.referencia||"",valorCompraCentavos:item.valor??null,
      pagamentoInicial:item.pagamentoInicial||"NAO_INFORMADO",resultadoPagamento:item.resultadoPagamento||"",
      formaPagamento:item.formaPagamento||"",caixinhaCentavos:item.caixinha||0,observacao:item.observacaoFinal||"",
      observacaoEntrega:item.observacaoEntrega||"",realizada:!!item.realizada,sincronizacao:"SINCRONIZADA",
      pwaLocalId:item.localId,atualizadoEm:serverTimestamp()
    };
    if(!item.firestoreId)data.criadoEm=serverTimestamp();
    const targetRef=doc(firestore,"entregas",candidate);
    const tombstoneRef=doc(firestore,"entregas","__excluida__"+candidate);
    const identityTombstoneRef=item.localId?doc(firestore,"entregas","__excluida_pwa__"+encodeURIComponent(item.localId)):null;
    try{
      id=await runTransaction(firestore,async tx=>{
        // A lápide por ID numérico protege entregas já vinculadas; a lápide por pwaLocalId
        // protege o intervalo em que o Firestore gravou, mas o aparelho ainda não salvou o ID.
        const identityTombstone=identityTombstoneRef?await tx.get(identityTombstoneRef):null;
        if(identityTombstone?.exists()){const deleted=new Error("DELIVERY_DELETED");deleted.code="DELIVERY_DELETED";throw deleted;}
        const tombstone=await tx.get(tombstoneRef);
        if(tombstone.exists()){
          // Colisão do ID aleatório: tenta outro. ID já conhecido: respeita a exclusão.
          if(!item.firestoreId&&!id)throw new Error("COLISAO_ID");
          const deleted=new Error("DELIVERY_DELETED");
          deleted.code="DELIVERY_DELETED";
          throw deleted;
        }
        const snap=await tx.get(targetRef);
        if(item.firestoreId){
          // Entrega que já existia no banco (painel, ZAP, outro aparelho). Se sumiu, foi excluída.
          if(!snap.exists()){const deleted=new Error("DELIVERY_DELETED");deleted.code="DELIVERY_DELETED";throw deleted;}
          // Quem criou a entrega define a identidade dela; não trocar.
          if(snap.data().pwaLocalId)data.pwaLocalId=snap.data().pwaLocalId;
        }else if(snap.exists()&&snap.data().pwaLocalId!==item.localId)throw new Error("COLISAO_ID");
        tx.set(targetRef,data,{merge:true});
        return targetRef.id;
      });
      saved=true;
    }catch(e){
      lastError=e;
      if(e.message!=="COLISAO_ID"||item.firestoreId||attempt===7)throw e;
      id=null;
    }
  }
  if(!saved)throw lastError||new Error("Não foi possível reservar um ID.");
  return id;
}
export function disconnectFirebase(){unsubscribe?.();unsubscribe=null;firestore=null;readyPromise=null}
