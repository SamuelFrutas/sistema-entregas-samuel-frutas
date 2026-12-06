import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { getAuth, signInAnonymously } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { getFirestore, collection, doc, getDocs, onSnapshot, runTransaction, serverTimestamp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyAniT2jFCHtCXfKVmBuLN2rVXMLlMQzAJI",
  authDomain: "sistema-de-entregas-bb409.firebaseapp.com",
  projectId: "sistema-de-entregas-bb409",
  storageBucket: "sistema-de-entregas-bb409.firebasestorage.app",
  messagingSenderId: "751451086790",
  appId: "1:751451086790:web:42bcb80f26758f04d95cc7"
};
let firestore, readyPromise, unsubscribe;

export function connectFirebase({onRemote,onStatus}) {
  if (readyPromise) return readyPromise;
  readyPromise=(async()=>{
    try {
      const app=initializeApp(firebaseConfig,"modo-entregador");
      const auth=getAuth(app);
      firestore=getFirestore(app);
      await signInAnonymously(auth);
      onStatus?.("Conectado ao Firebase");
      const ref=collection(firestore,"entregas");
      unsubscribe=onSnapshot(ref,snapshot=>{
        snapshot.docChanges().forEach(change=>{
          if(change.type==="removed")return;
          const d=change.doc, v=d.data(), id=Number(d.id);
          if(!Number.isSafeInteger(id)||id===0)return;
          onRemote?.({firestoreId:d.id,dia:v.dia||"",predio:v.predio||"",bloco:v.bloco||"",apartamento:v.apartamento||"",semEndereco:!!v.semEndereco,referencia:v.enderecoReferencia||"",valor:v.valorCompraCentavos??null,pagamentoInicial:v.pagamentoInicial||"NAO_INFORMADO",resultadoPagamento:v.resultadoPagamento||"",formaPagamento:v.formaPagamento||"",caixinha:v.caixinhaCentavos||0,observacaoEntrega:v.observacaoEntrega||"",observacaoFinal:v.observacao||"",realizada:!!v.realizada,dataConclusao:v.realizada?(v.atualizadoEm?.toDate?.().toISOString().slice(0,10)||v.dia||""):"",sincronizacao:"SINCRONIZADA",atualizadoEm:v.atualizadoEm?.toDate?.().toISOString()||"",criadoEm:v.criadoEm?.toDate?.().toISOString()||"",localId:v.pwaLocalId||"firestore:"+d.id});
        });
        onStatus?.("Firebase atualizado");
      },error=>onStatus?.("Falha ao receber: "+(error.message||"erro").slice(0,110)));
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
  let id=item.firestoreId||candidateId(),saved=false,lastError;
  for(let attempt=0;attempt<8&&!saved;attempt++){
    const ref=doc(firestore,"entregas",id);
    const data={
      dia:item.dataEntrega||item.dia||"",predio:item.predio||"",bloco:item.bloco||"",apartamento:item.apartamento||"",
      semEndereco:!!item.semEndereco,enderecoReferencia:item.referencia||"",valorCompraCentavos:item.valor??null,
      pagamentoInicial:item.pagamentoInicial||"NAO_INFORMADO",resultadoPagamento:item.resultadoPagamento||"",
      formaPagamento:item.formaPagamento||"",caixinhaCentavos:item.caixinha||0,observacao:item.observacaoFinal||"",
      observacaoEntrega:item.observacaoEntrega||"",realizada:!!item.realizada,sincronizacao:"SINCRONIZADA",
      pwaLocalId:item.localId,atualizadoEm:serverTimestamp()
    };
    if(!item.firestoreId)data.criadoEm=serverTimestamp();
    try{
      await runTransaction(firestore,async tx=>{
        const snap=await tx.get(ref);
        if(snap.exists()&&snap.data().pwaLocalId!==item.localId)throw new Error("COLISAO_ID");
        tx.set(ref,data,{merge:true});
      });
      saved=true;
    }catch(e){
      lastError=e;
      if(e.message!=="COLISAO_ID"||item.firestoreId)throw e;
      id=candidateId();
    }
  }
  if(!saved)throw lastError||new Error("Não foi possível reservar um ID.");
  return id;
}
export function disconnectFirebase(){unsubscribe?.();unsubscribe=null;firestore=null;readyPromise=null}
