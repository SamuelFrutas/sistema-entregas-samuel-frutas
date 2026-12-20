package br.com.samuelfrutas.modoentregador

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.os.Build
import android.webkit.WebChromeClient
import android.webkit.JavascriptInterface
import android.util.Log
import com.google.firebase.FirebaseApp
import com.google.firebase.appcheck.FirebaseAppCheck
import com.google.firebase.appcheck.playintegrity.PlayIntegrityAppCheckProviderFactory
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.DocumentChange
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.ListenerRegistration
import com.google.firebase.firestore.MetadataChanges
import org.json.JSONObject
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.ServiceWorkerController
import android.webkit.ServiceWorkerClient
import androidx.webkit.WebViewAssetLoader

class MainActivity : Activity() {
    private lateinit var webView: WebView
    private lateinit var assetLoader: WebViewAssetLoader
    private var deliveryRemovalListener: ListenerRegistration? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        FirebaseApp.initializeApp(this)
            ?: throw IllegalStateException("Firebase não configurado. Adicione google-services.json do app Modo Entregador.")
        FirebaseAppCheck.getInstance().installAppCheckProviderFactory(
            PlayIntegrityAppCheckProviderFactory.getInstance()
        )
        assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = true
            settings.javaScriptCanOpenWindowsAutomatically = false
            webChromeClient = WebChromeClient()
            addJavascriptInterface(NativeAppCheckBridge(), "NativeAppCheck")
            addJavascriptInterface(NativeDeliverySyncBridge(), "NativeDeliverySync")
            addJavascriptInterface(NativeWhatsAppBridge(), "NativeWhatsApp")
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest): WebResourceResponse? {
                    return assetLoader.shouldInterceptRequest(request.url)
                }
                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest): Boolean {
                    if (request.url.host == "appassets.androidplatform.net") return false
                    if (request.url.scheme == "https" || request.url.scheme == "http") {
                        return try {
                            startActivity(Intent(Intent.ACTION_VIEW, request.url))
                            true
                        } catch (error: Exception) {
                            Log.e("ModoEntregador", "Não foi possível abrir o link externo", error)
                            true
                        }
                    }
                    return true
                }
            }
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            ServiceWorkerController.getInstance().setServiceWorkerClient(object : ServiceWorkerClient() {
                override fun shouldInterceptRequest(request: WebResourceRequest): WebResourceResponse? {
                    return assetLoader.shouldInterceptRequest(request.url)
                }
            })
        }

        setContentView(webView)
        if (savedInstanceState == null) {
            webView.loadUrl("https://appassets.androidplatform.net/assets/www/index.html")
        } else {
            webView.restoreState(savedInstanceState)
        }
    }



    private fun startNativeDeliverySync() {
        if (deliveryRemovalListener != null) return
        FirebaseAuth.getInstance().signInAnonymously()
            .addOnSuccessListener {
                deliveryRemovalListener = FirebaseFirestore.getInstance()
                    .collection("entregas")
                    .addSnapshotListener(MetadataChanges.INCLUDE) { snapshot, error ->
                        if (error != null) {
                            Log.e("ModoEntregador", "Falha na sincronização nativa de entregas", error)
                            return@addSnapshotListener
                        }
                        if (snapshot == null) return@addSnapshotListener

                        snapshot.documentChanges.forEach { change ->
                            val document = change.document
                            val id = document.id
                            val isTombstone = document.getString("tipoDocumento") == "exclusao_entrega"
                            val deletedId = if (isTombstone) {
                                document.getString("firestoreId") ?: id.removePrefix("__excluida__")
                            } else if (change.type == DocumentChange.Type.REMOVED) {
                                id
                            } else {
                                null
                            }
                            if (deletedId?.toLongOrNull() != null) {
                                val deletion = JSONObject().apply {
                                    put("firestoreId", deletedId)
                                    put("pwaLocalId", document.getString("pwaLocalId"))
                                }
                                val js = "window.__nativeDeliveryRemoved && window.__nativeDeliveryRemoved($deletion)"
                                webView.post { webView.evaluateJavascript(js, null) }
                            }
                        }

                        if (!snapshot.metadata.isFromCache) {
                            val remoteIds = snapshot.documents.mapNotNull { document ->
                                val id = document.id
                                val isConfig = id == "__config_entregador__" ||
                                    document.getString("tipoDocumento") == "configuracao_entregador"
                                if (!isConfig && id.toLongOrNull() != null) id else null
                            }
                            val jsonIds = org.json.JSONArray(remoteIds).toString()
                            webView.post {
                                webView.evaluateJavascript(
                                    "window.__nativeDeliverySnapshot && window.__nativeDeliverySnapshot($jsonIds)",
                                    null
                                )
                            }
                        }
                    }
            }
            .addOnFailureListener { error ->
                Log.e("ModoEntregador", "Falha na autenticação da sincronização nativa", error)
            }
    }

    private inner class NativeDeliverySyncBridge {
        @JavascriptInterface
        fun start() {
            runOnUiThread { startNativeDeliverySync() }
        }
    }

    private inner class NativeWhatsAppBridge {
        @JavascriptInterface
        fun openWhatsApp(phone: String) {
            val digits = phone.filter { it.isDigit() }
            if (digits.length < 12 || digits.length > 13) return
            runOnUiThread {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/$digits")))
                } catch (error: Exception) {
                    Log.e("ModoEntregador", "Não foi possível abrir o WhatsApp", error)
                }
            }
        }
    }

    private inner class NativeAppCheckBridge {
        @JavascriptInterface
        fun getToken(callbackId: String) {
            if (!callbackId.matches(Regex("[A-Za-z0-9_-]{1,80}"))) return
            FirebaseAppCheck.getInstance().getAppCheckToken(false)
                .addOnSuccessListener { result ->
                    val token = JSONObject.quote(result.token)
                    val expiry = result.expireTimeMillis
                    webView.post {
                        webView.evaluateJavascript(
                            "window.__nativeAppCheckResolve && window.__nativeAppCheckResolve(${JSONObject.quote(callbackId)}, $token, $expiry, null)",
                            null
                        )
                    }
                }
                .addOnFailureListener { error ->
                    Log.e("ModoEntregador", "Falha ao obter App Check", error)
                    webView.post {
                        webView.evaluateJavascript(
                            "window.__nativeAppCheckResolve && window.__nativeAppCheckResolve(${JSONObject.quote(callbackId)}, null, 0, ${JSONObject.quote(error.message ?: "Falha no App Check")})",
                            null
                        )
                    }
                }
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        webView.saveState(outState)
        super.onSaveInstanceState(outState)
    }

    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        if (::webView.isInitialized && webView.canGoBack()) webView.goBack()
        else super.onBackPressed()
    }

    override fun onDestroy() {
        deliveryRemovalListener?.remove()
        deliveryRemovalListener = null
        if (::webView.isInitialized) webView.destroy()
        super.onDestroy()
    }
}