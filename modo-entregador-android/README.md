# Modo Entregador — pacote Android isolado

Projeto Android separado do aplicativo nativo existente em `app/`. Empacota os arquivos do PWA em assets locais e os abre em um WebView com origem HTTPS local via AndroidX WebKit.

## Identificador Android

`br.com.samuelfrutas.modoentregador`

Esse identificador é exclusivo do novo APK e não altera nem substitui o aplicativo atual.

## Firebase e App Check — configuração obrigatória

O wrapper inicializa o Firebase Android e instala **Play Integrity App Check** nativamente. A ponte JavaScript entrega o token emitido pelo SDK Android ao Firebase Web SDK por meio de um `CustomProvider`. Assim, as chamadas Auth/Firestore feitas pelo PWA dentro do APK usam o token App Check nativo, sem tentar executar Play Integrity no navegador.

Antes de compilar:
1. No mesmo projeto Firebase `sistema-de-entregas-bb409`, adicione um novo aplicativo **Android** com o pacote `br.com.samuelfrutas.modoentregador`.
2. Baixe o arquivo `google-services.json` desse novo aplicativo e coloque-o em `modo-entregador-android/app/google-services.json`. **Não copie o JSON do APK antigo**, pois ele identifica outro pacote.
3. Registre esse novo aplicativo em Firebase App Check com Play Integrity e cadastre o SHA-256 do certificado que assinará o APK. O certificado de debug do CI pode ser obtido no passo `Signing report` do workflow; para distribuição, use a chave definitiva de assinatura e registre o SHA-256 correspondente.
4. Não altere enforcement nem as configurações do aplicativo antigo. Valide primeiro as métricas e o novo app.

O app web aberto no navegador continua no fluxo atual; a ponte nativa só é ativada quando o APK fornece `NativeAppCheck`.

## Construção

Requer JDK 17 e Gradle 8.10.2:

```bash
gradle -p modo-entregador-android assembleDebug
```

APK:
`modo-entregador-android/app/build/outputs/apk/debug/app-debug.apk`

O workflow manual **Build Modo Entregador APK** também compila o pacote isolado e publica o APK como artifact.

## Armazenamento e sincronização

- Dados locais: IndexedDB, no armazenamento privado do novo aplicativo.
- HTML/CSS/JS são incluídos no APK; a interface inicia sem baixar o site.
- Sincronização usa autenticação anônima, projeto Firebase existente e coleção `entregas`.
- A cópia em `app/src/main/assets/www/` deve acompanhar os arquivos de `modo-entregador/` a cada atualização.

## Limite de validação

O código da ponte App Check foi implementado, mas só será possível confirmar a emissão de tokens e a sincronização real depois que o novo app Android for registrado no Firebase, receber seu `google-services.json`, tiver o certificado registrado no App Check e for instalado em um aparelho compatível. O APK antigo e suas configurações permanecem intocados.
