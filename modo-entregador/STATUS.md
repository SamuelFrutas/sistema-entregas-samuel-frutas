# Modo Entregador — controle do projeto

## Escopo protegido
Desenvolvimento isolado nesta pasta e branch `feature/modo-entregador-pwa`.
Não alterar `app/`, `dashboard/`, `firestore.rules` nem a configuração existente do Firebase.

## Etapas
- [x] 1. Auditoria técnica e definição segura da integração — CONCLUÍDA
- [x] 2. Implementação do PWA, banco local e recursos operacionais — CÓDIGO IMPLEMENTADO; aceite em aparelho real pendente
- [x] 3. Integração e sincronização com Firestore — CÓDIGO IMPLEMENTADO E REVISADO; aceite real Firebase/App Check e teste bidirecional pendentes
- [ ] 4. Preparação do APK Android
- [ ] 5. Testes finais e entrega

## Resultado da etapa 1
- O APK atual usa SQLite local e sincroniza com a coleção Firestore `entregas`.
- Os documentos do Firestore usam IDs numéricos em formato de texto; o APK converte esses IDs para `Long` e importa os registros no SQLite.
- O Dashboard cria IDs negativos com transação no documento `configuracoes/entregador`.
- As regras atuais permitem ao usuário anônimo ler e gravar em `entregas`, mas não permitem que ele leia ou altere `configuracoes/entregador`.
- Portanto, o PWA não pode usar diretamente o contador de IDs do Dashboard. Estratégia definida: gerar um candidato negativo aleatório e reservar o ID com transação no próprio documento de `entregas`, verificando que ele ainda não existe antes de criar. Assim, não depende do documento restrito e evita colisão com IDs positivos do APK. A implementação ainda deverá validar isso em testes.
- Mapeamento dos dados do protótipo para o Firestore:
  - `valor` → `valorCompraCentavos`
  - `caixinha` → `caixinhaCentavos`
  - `observacaoFinal` → `observacao`
  - `referencia` → `enderecoReferencia`
  - `sync` → `sincronizacao`
  - Os campos de interface `semBloco`, `letras` e `ordem` ficam locais, pois não fazem parte do modelo atual do Firestore.
- Estados de pagamento existentes: `PAGO_ADIANTADO`, `NAO_PAGO`, `NAO_INFORMADO`; resultado final: `PAGO` ou `NAO_PAGO`; forma de pagamento: `DINHEIRO` ou `CARTAO`.
- O protótipo atual usa `localStorage` e contém registros de demonstração. Não serão migrados nem enviados ao Firebase.
- O Firebase Web App usa autenticação anônima para o aplicativo de entregas. As regras existentes não precisam ser alteradas para o acesso atual à coleção `entregas`.
- O APK também inicializa App Check com Play Integrity. A integração web deverá ser avaliada separadamente; não alterar configuração nem enforcement do Firebase nesta etapa.

## Arquitetura definida para as próximas etapas
- PWA independente dentro desta pasta.
- IndexedDB como banco local persistente no aparelho; interface e arquivos estáticos preparados para abrir offline após a primeira instalação/carregamento.
- Sincronização local-first: salvar primeiro no aparelho, enviar com internet, confirmar somente após resposta do Firestore e manter pendências para nova tentativa.
- IDs negativos reservados por transação Firestore; IDs positivos permanecem para o APK existente.
- Nenhum dado de demonstração; nenhum recurso destrutivo de exclusão nesta primeira versão.

## Limitações e validações pendentes
- Confirmar compatibilidade de App Check para o cliente web sem alterar as configurações atuais.
- Testar em dispositivos reais: persistência offline, transação de reserva de ID, leitura nos dois sentidos (PWA ↔ APK), retomada após reconexão e conflitos.
- A conclusão desta auditoria não significa que o PWA, a sincronização ou o APK já foram implementados.

## Histórico
- Ajustes adicionais da etapa 2: transações IndexedDB aguardam conclusão; opção de bloco com letras; estratégia de cache offline revisada. Commits: `32d6f27`, `3a651ab`, `ade55d9`, `c5cdc23`.
- Branch criada: `feature/modo-entregador-pwa`
- Nenhum arquivo do APK antigo, Dashboard ou regras Firebase foi alterado.

## Etapa 2 — andamento
- Criados `index.html`, `styles.css`, `app.js`, `manifest.webmanifest` e `sw.js` dentro de `modo-entregador/`.
- Interface permite cadastrar, editar, listar e finalizar entregas.
- Incluída a opção de permitir letras no campo bloco, mantendo a validação numérica padrão quando a opção fica desmarcada.
- Leituras e gravações IndexedDB agora aguardam a conclusão da transação, não apenas o sucesso da requisição, reduzindo o risco de informar salvamento antes da confirmação do banco.
- Service worker atualizado: navegação tenta a rede e usa a cópia em cache quando offline; arquivos locais continuam com cache-first. Requisições externas não são interceptadas.
- Corrigida a validação numérica de prédio, bloco e apartamento; campos são habilitados/desabilitados conforme as opções “sem bloco” e “sem endereço”.
- Persistência local implementada com IndexedDB; não depende de localStorage para os registros.
- Manifesto e service worker adicionados para instalação e cache do aplicativo após o primeiro carregamento.
- Registros novos ficam marcados como `sincronizacao: PENDENTE` e mantêm um identificador local separado do futuro ID do Firestore.
- Nenhum dado demonstrativo foi incluído e nenhuma área protegida foi alterada.
- A etapa ainda NÃO está concluída: falta validar o código em navegador/dispositivo, testar persistência após fechar/reabrir e testar o modo offline. A sincronização Firebase pertence à etapa 3.


## Proteções locais adicionais — implementação
- Banco IndexedDB atualizado para versão 2, com armazenamento separado para metadados e rascunhos, sem apagar a loja existente de entregas.
- Formulário de nova entrega/edição passa a salvar rascunhos automaticamente no IndexedDB durante o preenchimento e recuperá-los na próxima abertura.
- A tela informa o estado da proteção de armazenamento e tenta solicitar a persistência via `navigator.storage.persist()`; quando o navegador não concede esse recurso, informa a limitação sem bloquear o uso.
- O app mostra estimativa de espaço utilizado quando o navegador disponibiliza essa informação.
- O service worker recebeu nova versão de cache para atualizar os arquivos da aplicação.
- A gravação das entregas continua aguardando o evento `complete` da transação IndexedDB antes de confirmar o salvamento.
- Aviso na interface orienta a não limpar os dados nem desinstalar o app antes da sincronização com Firebase.
- Importante: persistência do navegador reduz o risco de limpeza automática, mas não protege contra desinstalação, limpeza manual dos dados, defeito/perda do aparelho ou corrupção do armazenamento. A sincronização com Firebase e a confirmação remota ainda serão necessárias.

## Critérios para encerrar a etapa 2
- [ ] Validar sintaxe e execução em navegador compatível.
- [ ] Testar criar/editar entrega, fechar e reabrir o app e recuperar rascunho.
- [ ] Testar modo avião, reinício do aparelho e permanência dos registros locais.
- [ ] Confirmar instalação PWA e abertura offline após primeiro carregamento.
- [ ] Comparar e completar os recursos do protótipo que fazem parte do fluxo operacional antes de declarar paridade.


## Fechamento da implementação da etapa 2
- Tela de revisão adicionada: antes de gravar uma nova entrega ou alteração, o entregador confere endereço, observação, situação do pagamento e valor e confirma explicitamente.
- Busca adicionada às listas de pendentes e realizadas, pesquisando endereço e observações.
- Reordenação manual das entregas pendentes adicionada com setas; a nova ordem é persistida no IndexedDB.
- Tela Meu Dia adicionada com caixinhas, quantidade de entregas, valor fixo de R$ 8,00 por entrega e total calculado, conforme a regra do protótipo.
- Corrigido o parser de valores para aceitar entrada com vírgula decimal (ex.: 12,50) e ponto decimal (ex.: 12.50).
- O formulário de nova entrega/edição mantém rascunho automático recuperável e solicita armazenamento persistente ao navegador.
- Cache do service worker atualizado para v4.
- Verificação estática realizada: sintaxe JavaScript aprovada por compilação; presença dos elementos de revisão, status de armazenamento e recuperação de rascunho confirmada.
- Não foi possível executar teste real de navegador Android, instalação, modo avião, encerramento forçado ou reinício do aparelho neste ambiente. Esses testes de aceite ainda precisam ser realizados no dispositivo antes de declarar a etapa 2 validada em produção.
- Recursos do protótipo não incluídos nesta etapa: menu expandido, tela informativa de sincronização, configuração do WhatsApp e palavra diária. A sincronização real permanece na etapa 3; nenhuma informação demonstrativa do protótipo foi importada.


## Etapa 3 — implementação inicial
- Criado `firebase-sync.js` com Firebase Web SDK modular (Firebase 11.10.0), usando o mesmo projeto e configuração pública do Web App já utilizado pelo Dashboard.
- Autenticação anônima iniciada pelo PWA, compatível com a condição `deliveryApp()` das regras atuais. Nenhuma regra foi alterada.
- Sincronização local-first: registros locais com estado `PENDENTE` são enviados quando há conexão; só passam para `SINCRONIZADA` após confirmação da transação Firestore.
- Documentos novos recebem ID numérico negativo reservado por transação no próprio documento da coleção `entregas`, sem depender do documento restrito `configuracoes/entregador`. Colisões são detectadas e tentadas novamente.
- Documentos existentes atualizados pelo PWA reutilizam o `firestoreId` já associado.
- Proteção idempotente adicionada: antes de criar um novo documento sem `firestoreId`, a transação procura `pwaLocalId` no Firestore e reutiliza o documento encontrado. Isso evita duplicar uma entrega se o navegador fechar depois da gravação remota e antes de salvar o ID local.
- Mesclagem de alterações recebidas do Firestore serializada em fila para impedir que callbacks simultâneos disputem gravações no IndexedDB. Alterações locais pendentes continuam protegidas contra sobrescrita por dados remotos antigos.
- Corrigido o mapeamento do campo `dia` do Firestore para `dataEntrega` no modelo local do PWA.
- Texto de orientação atualizado: agora informa que a sincronização é automática quando houver internet, sem afirmar que será ativada futuramente.
- Cache do service worker atualizado para v6 para distribuir os ajustes recentes.
- Listener em tempo real recebe alterações do APK/Dashboard e importa documentos numéricos para o IndexedDB, preservando registros locais que ainda estejam pendentes.
- Gravados os campos conforme o contrato existente: `dia`, endereço, `valorCompraCentavos`, estados e forma de pagamento, `caixinhaCentavos`, `observacao`, `observacaoEntrega`, `realizada`, `sincronizacao`, `criadoEm` e `atualizadoEm`. Campos locais como `semBloco`, `letras` e `ordem` não são enviados.
- A integração Firebase é carregada sob demanda; o app principal continua inicializando sem depender do SDK remoto, preservando a abertura offline.
- Service worker atualizado para cache v5 e inclui o módulo local de sincronização.
- Retry automático adicionado para falhas transitórias de sincronização: tentativas progressivas de 5 segundos até 5 minutos, enquanto houver entregas pendentes e internet disponível; ao esvaziar a fila, o intervalo é reiniciado.
- Cache do service worker atualizado para v7 após a alteração do mecanismo de retry.
- Verificação estática executada novamente após os ajustes: sintaxe de `app.js` aprovada; sintaxe do módulo Firebase aprovada após isolar imports/exports; fila de mesclagem remota, proteção de pendências locais, mapeamento de data, busca por identidade local e cache v6 confirmados.
- **Aceite externo ainda pendente:** autenticação real no domínio de hospedagem, possível exigência de App Check para Web, permissões efetivas, reserva de IDs concorrente, importação do APK, atualizações bidirecionais e retomada após falha de rede. O código da integração está implementado, mas não é correto declarar a sincronização validada em produção sem esses testes reais.
- **Paridade visual ainda pendente:** a interface atual do PWA está simplificada e ainda não reproduz integralmente o menu, as telas e os componentes visuais do protótipo `samuel-prototipos/entregador/index.html`. O protótipo continua sendo a referência; essa diferença precisa ser corrigida sem comprometer a sincronização nem o uso offline.
- Nenhuma alteração foi feita em `app/`, `dashboard/` ou `firestore.rules`.


## Etapa 4 — auditoria do padrão Android existente
- Revisado em modo somente leitura o código nativo em `app/src/main/java/br/com/samuelfrutas/entregas/`. Nenhum arquivo de `app/` foi alterado.
- O `MainActivity` instala App Check antes de iniciar a sincronização, usando `PlayIntegrityAppCheckProviderFactory`.
- A classe `FirebaseSync` usa `FirebaseAuth.getInstance()`; quando não há usuário autenticado, chama `signInAnonymously()`. Portanto, o padrão de autenticação Firebase é anônimo, sem login/senha de entregador.
- A sincronização nativa usa a coleção `entregas` e o ID numérico convertido para texto como ID do documento. Os dados e estados de pagamento confirmados no código correspondem ao mapeamento documentado acima.
- O APK nativo gera IDs locais positivos via SQLite AUTOINCREMENT. O listener importa documentos com IDs numéricos, inclusive negativos, preservando o mesmo ID no SQLite. A estratégia do PWA de reservar IDs negativos no Firestore mantém separação dos IDs positivos gerados pelo APK.
- O PWA já executa `signInAnonymously()` no mesmo projeto Firebase e usa a mesma coleção. Isso reproduz o mecanismo de autenticação Firebase do APK.
- Diferença técnica importante: o APK aplica App Check com Play Integrity nativo. O navegador/PWA não pode usar esse mesmo provider Android diretamente; a proteção App Check para Web é outro mecanismo e não deve ser confundida com Play Integrity. Não alterar enforcement, provedores ou configurações do projeto Firebase sem validação.
- Decisão de segurança para a etapa 4: preservar integralmente o APK atual e preparar o empacotamento Android do Modo Entregador de forma isolada. Não substituir nem editar o módulo `:app`, nem modificar as regras ou configurações Firebase existentes.
- A construção e instalação do novo pacote Android ainda não foram executadas. É necessário manter a origem dos arquivos PWA, o comportamento offline e a sincronização Firestore no pacote separado; qualquer teste real de App Check/Play Integrity deverá ser feito no aparelho e sem comprometer o APK em uso.


## Etapa 4 — primeira preparação Android isolada
- Criado projeto Android separado em `modo-entregador-android/`, sem incluir ou modificar o módulo nativo existente `:app`.
- O novo pacote tem applicationId próprio: `br.com.samuelfrutas.modoentregador`; não substitui o APK instalado atualmente.
- Implementado shell Android com WebView + AndroidX WebKit `WebViewAssetLoader`, servindo os arquivos empacotados em uma origem HTTPS local. O HTML/CSS/JS do PWA foi copiado para `app/src/main/assets/www/`; assim, a interface abre sem depender de baixar o site.
- Habilitado JavaScript e DOM Storage para IndexedDB. O PWA continua usando seu SDK Firebase Web e autenticação anônima do mesmo projeto/coleção.
- Adicionado workflow manual `.github/workflows/build-modo-entregador-apk.yml` para compilar somente o pacote novo e publicar o APK como artifact. O workflow ainda não foi executado.
- Adicionado README com instruções e limitações.
- **Limitação crítica mantida explícita:** o wrapper ainda não integra o token App Check Play Integrity nativo ao Firebase Web dentro do WebView. Autenticação anônima não substitui App Check. Não alteramos configuração Firebase, enforcement, regras nem o APK existente. A sincronização só poderá ser considerada pronta após validar essa proteção e os testes reais.
- Build, instalação em aparelho, funcionamento offline, IndexedDB e sincronização ainda não foram testados. Esta etapa é uma preparação de código, não um APK validado.


### Etapa 4 — App Check nativo integrado no código
- O novo wrapper Android agora inicializa o Firebase Android e instala `PlayIntegrityAppCheckProviderFactory` antes de carregar a aplicação WebView.
- Implementada ponte JavaScript restrita ao WebView empacotado: o Android obtém `FirebaseAppCheck.getAppCheckToken(false)` e devolve token + validade ao código web.
- O módulo Firebase Web usa `CustomProvider` somente quando a ponte nativa está presente. O PWA aberto no navegador mantém o fluxo web atual.
- Adicionados Firebase BoM e dependência `firebase-appcheck-playintegrity`, plugin Google Services e documentação de configuração.
- A cópia empacotada de `firebase-sync.js` foi atualizada e conferida byte a byte com a origem.
- Verificação estática: sintaxe JS PASS; dependência Play Integrity presente; instalação nativa e ponte de token presentes; pacote Android separado preservado.
- **Configuração local confirmada:** o arquivo `modo-entregador-android/app/google-services.json` foi conferido e já contém o cliente Android `br.com.samuelfrutas.modoentregador`. O build do APK isolado já foi executado com sucesso em CI; falta concluir o aceite no aparelho e confirmar App Check Play Integrity com o SHA-256 do certificado do APK de teste. Nenhum enforcement nem configuração do aplicativo antigo foi alterado.


## Atualização — fidelidade visual e migração da interface
- A interface do PWA foi substituída pela estrutura HTML, CSS e JavaScript de interação do protótipo oficial `samuel-prototipos/entregador/index.html`, preservando menu lateral, início, pendentes, realizadas, Meu Dia, sincronização, configurações, etapas do cadastro e cartões originais.
- O CSS foi extraído do protótipo sem redesenho; a página agora usa o mesmo shell visual e navegação do protótipo.
- A camada de persistência da interface foi adaptada para o IndexedDB já existente (`modo-entregador-local`, versão 2), sem usar localStorage para armazenar entregas. O localStorage permanece apenas para preferências locais e cache da palavra diária.
- A sincronização Firebase foi conectada ao fluxo do protótipo: gravação local primeiro, envio de pendências, atualização de IDs negativos reservados no Firestore, recebimento de alterações remotas e novas tentativas após falhas de rede.
- IDs locais novos são negativos para manter separação dos IDs positivos criados pelo APK; o ID é atualizado após confirmação do Firestore.
- O texto da tela de sincronização foi corrigido para informar IndexedDB, e o rodapé não afirma mais que o protótipo está desconectado da produção.
- A cópia Android em `modo-entregador-android/app/src/main/assets/www/` foi atualizada para acompanhar os arquivos do PWA.
- Verificação estática de sintaxe JavaScript executada após a migração. Ainda falta validação visual em aparelho, teste de persistência após reiniciar, teste bidirecional PWA ↔ APK e build do APK.
- O `google-services.json` já existente foi conferido e contém um cliente Android para `br.com.samuelfrutas.modoentregador`, portanto a etapa de configuração local do pacote está atendida. Ainda falta confirmar no Firebase App Check o cadastro do novo app com Play Integrity e registrar o SHA-256 do certificado de assinatura usado no build/teste; não foi alterado enforcement, regra ou configuração do app antigo.


## Build de validação — 06/12/2026
- Workflow **Build Modo Entregador APK #25** concluído com sucesso: compilação Gradle, verificação de existência do APK e upload do artefato aprovados.
- Pacote compilado: `br.com.samuelfrutas.modoentregador`.
- SHA-256 do certificado debug deste artefato: `4C:CE:A0:0C:FE:F0:DA:90:57:61:D1:38:53:52:FA:A8:F8:DE:75:D2:6B:9C:6F:E8:F6:AF:76:2B:CC:9C:1C:4B`.
- O certificado debug gerado pelo runner do GitHub Actions pode mudar entre execuções; para distribuição e App Check estável, será necessário assinar com uma chave própria protegida em segredo do repositório e registrar o SHA-256 correspondente.
- O APK está pronto para teste de instalação e interface. Ainda não foi instalado em aparelho real; persistência após reinício, operação offline e sincronização bidirecional continuam sem aceite de dispositivo.
- A validação do build não equivale à validação de App Check/Play Integrity em produção. Confirmar o cadastro do certificado atual no App Check antes de exigir sincronização protegida.
