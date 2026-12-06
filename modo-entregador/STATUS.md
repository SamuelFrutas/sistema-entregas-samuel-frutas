# Modo Entregador — controle do projeto

## Escopo protegido
Este projeto será desenvolvido somente nesta pasta. Não alterar `app/`, `dashboard/`, `firestore.rules` nem a configuração existente do Firebase.

## Etapas
- [ ] 1. Auditoria técnica e definição segura da integração — EM ANDAMENTO
- [ ] 2. Aplicativo PWA com banco local e funcionamento offline
- [ ] 3. Integração e sincronização com Firestore
- [ ] 4. Preparação do APK Android
- [ ] 5. Testes finais e entrega

## Decisões e alertas
- O app Android atual usa SQLite e sincroniza com a coleção Firestore `entregas`.
- O Firestore aceita autenticação anônima para leitura e gravação em `entregas`; a coleção `configuracoes/entregador` é restrita ao usuário do Dashboard.
- O Dashboard já reserva IDs negativos usando uma transação no documento de configuração. Portanto, o novo app não pode simplesmente gerar IDs negativos aleatórios: isso pode causar colisão.
- O app Android importa IDs numéricos do Firestore e grava registros recebidos no SQLite com o mesmo ID.
- O novo app deve usar exatamente os campos existentes do Firestore e não enviar dados de demonstração.
- Nenhuma alteração foi feita nos sistemas protegidos.

## Próximo passo
Concluir a auditoria do fluxo de IDs, campos e conflitos; só então iniciar a implementação.
