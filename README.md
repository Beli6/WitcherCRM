# Witcher CRM

CRM imobiliário construído com React, TypeScript e Vite.

## Publicação na Vercel

O projeto inclui `vercel.json` para SPA, build Vite e cabeçalhos básicos de segurança.

```bash
npx vercel login
npx vercel link
npm run deploy
npx vercel domains add witcher.crm
```

No painel DNS do registrador de `witcher.crm`, a Vercel informará os registros exatos. Normalmente o domínio raiz usa um registro `A` para os IPs da Vercel ou `CNAME` para o endereço fornecido no painel. Não invente esses registros: copie os valores exibidos pela Vercel após adicionar o domínio.

Configure também no projeto da Vercel:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`
- `VITE_SUPABASE_ORGANIZATION_ID`
- `VITE_META_APP_ID`
- `VITE_META_WHATSAPP_CONFIG_ID`
- `VITE_META_INSTAGRAM_REDIRECT_URI=https://witcher.crm`
- `VITE_META_GRAPH_API_VERSION=v27.0`

## Desenvolvimento local

```bash
npm install
npm run dev
```

`npm run build` compila e gera a versão de produção; `npm run lint` executa o Oxlint.

## Supabase

O acesso ao CRM exige autenticação via Supabase; sem a configuração, o aplicativo não libera o conteúdo. Configure o login por e-mail/senha e, se desejar, Google OAuth, além de equipes, solicitações de acesso e configurações compartilhadas:

1. Crie um projeto Supabase e copie `.env.example` para `.env.local`.
2. Preencha `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` e `VITE_SUPABASE_ORGANIZATION_ID` (o ID é usado para registrar solicitações antes do primeiro login).
3. Configure e publique a migração:

   ```bash
   npx supabase login
   npx supabase link --project-ref SEU_PROJECT_REF
   npx supabase db push
   ```

4. Antes de inicializar a organização, cadastre no SQL Editor do Supabase o e-mail do primeiro Executivo autorizado:

   ```sql
   insert into public.bootstrap_admin_allowlist (email)
   values ('admin@seudominio.com');
   ```

5. Inicie a aplicação, entre com essa conta (e-mail/senha ou Google) e inicialize a organização. Copie o ID da organização criada para `VITE_SUPABASE_ORGANIZATION_ID` e reinicie o Vite.
6. Configure Google OAuth no painel do Supabase, incluindo a URL de callback exibida nas configurações de autenticação.
7. Configure os segredos e publique as Edge Functions:

   ```bash
   npx supabase secrets set APP_URL=https://seu-dominio.com
   npx supabase functions deploy approve-access-request
   npx supabase functions deploy manage-team-user
   npx supabase functions deploy validate-property-media
   ```

   `SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY` devem existir somente como segredos no ambiente Supabase. Nunca coloque a service-role key em variáveis `VITE_*` nem no navegador.

## Escopo conectado

Com Supabase configurado, login, solicitação/aprovação de acesso, perfis, equipes e configurações administrativas usam o banco e políticas RLS; criação/edição de usuário passa pela Edge Function `manage-team-user`, que envia convite por e-mail.

Os cadastros de imóveis, clientes e negociações usam o banco quando Supabase está configurado. Registros que existiam apenas no `localStorage` não são importados automaticamente; exporte-os/registre-os novamente após configurar o projeto.

A fila de qualidade/publicação usa o banco. A migração `202612020002_admin_operations_quality.sql` exige 15 fotos e 1 vídeo validados, guarda decisões por versão, invalida a aprovação quando dados essenciais ou mídia mudam e bloqueia a mudança para `published` sem aprovação atual. A Edge Function `validate-property-media` confere a assinatura dos arquivos enviados antes de os considerar válidos.

No cadastro/edição do imóvel há uma galeria para envio múltiplo e arrastar-e-soltar, prévia de fotos/vídeos, progresso por arquivo, reordenação e capa, substituição, exclusão e detecção de duplicados por SHA-256. A mídia fica em um bucket privado do Supabase Storage; limites de tipo e tamanho também são aplicados no bucket.

No formulário de criação do imóvel, fotos e vídeos podem ser selecionados antes de salvar; com Supabase configurado, os arquivos são enviados depois que o imóvel é criado. Na edição, a galeria também permite selecionar, visualizar e gerenciar as mídias. A migração `202612030001_verified_profiles_media_access.sql` restringe a leitura da mídia às permissões do imóvel, exige e-mail confirmado ou identidade Google verificada para operações autenticadas e cria o bucket privado de fotos de perfil. Nome, e-mail, telefone e foto podem ser vistos por membros da mesma imobiliária; cada usuário pode alterar a própria foto pelo controle de perfil. Administradores também podem selecionar ou substituir a foto ao criar ou editar um usuário na aba Equipes & acessos, após aplicar `202612030003_admin_user_avatar_management.sql`.

No primeiro acesso, o onboarding pergunta a experiência com sistemas usados em empresas (como CRM/ERP) e o ramo em que a pessoa pretende trabalhar ou já trabalhou, e depois apresenta um guia das abas e ações principais. As respostas e a conclusão ficam salvas no perfil Supabase. A migração `202612030002_onboarding_work_profile.sql` adiciona os campos de experiência e ramo ao perfil. Para usar confirmação por e-mail, mantenha a confirmação de e-mail habilitada nas configurações de autenticação do Supabase. O login Google exige configurar o provedor no painel e a URL de callback.

As Edge Functions usam a versão exata `@supabase/supabase-js@2.120.0` no import remoto, em alinhamento com a versão travada no `package-lock.json`.

O botão “Publicar no site” registra a autorização de publicação no banco. Ele **não publica nem sincroniza** com um site, portal ou endpoint XML/API: cada canal externo exige uma integração implementada, credenciais e homologação próprias.

O módulo de Filas usa a migração `202612020003_distribution_queues.sql`. Ela persiste filas, membros e equipes, presença/check-in, filtros por origem e bairro, horários, prioridades, estratégias (rodízio, peso, menor carga e manual), ofertas com aceite, tentativas e auditoria. Leads criados na aba Clientes acionam as filas automáticas compatíveis; a ação manual de distribuição e a recusa de uma oferta também passam pelo motor SQL, que valida disponibilidade, limites, exclusões, elegibilidade e contingência.

## Auditoria integral e alertas por e-mail

A migração `202612030007_system_execution_audit.sql` cria o registro `system_execution_events`, vinculado ao usuário e à organização em todas as alterações de tabelas operacionais. A aba Configurações → Sistema → Execução do sistema usa RLS para mostrar esses registros exclusivamente ao perfil executivo cujo nome é **Bruno Elias Martins Ribeiro** e cujo e-mail é **witcherbruno300@gmail.com**.

Mudanças em propostas, visitas, usuários, acessos, marketing, pesquisas e eventos financeiros são classificadas como importantes e colocadas em `email_notification_queue`. Para enviar esses eventos por e-mail:

1. Crie uma conta/configure o domínio no Resend ou use seu provedor compatível.
2. Configure somente no Supabase:

   ```bash
   npx supabase secrets set RESEND_API_KEY=re_...
   npx supabase secrets set SYSTEM_EMAIL_FROM="Witcher CRM <auditoria@seudominio.com>"
   npx supabase functions deploy process-system-emails
   ```

3. Invoque `process-system-emails` em um agendador seguro a cada minuto, com a autorização de service role ou um cron job do Supabase. A função aceita `POST`, processa até 50 notificações pendentes e registra tentativas, envios e falhas.

A entrega em segundo plano não é ativada apenas configurando o CRM: o provedor de e-mail, o domínio autenticado e o agendador precisam estar homologados. Nenhum segredo pode ser colocado em variável `VITE_*`.

Ofertas com prazo são reprocessadas quando um administrador usa “Processar expiradas” na tela Filas; a migração não instala um agendador Supabase, então o vencimento ainda não é processado em segundo plano sem atividade na aplicação. A primeira versão do motor cobre apenas leads/negociações e canais registrados como origem do lead. Filas de imóveis e mensagens, integrações reais de IA, gatilhos de SLA, histórico visual detalhado, prioridade por cliente recorrente/dono do imóvel e publicação de canais externos continuam pendentes. Não são apresentados como ativos.

O módulo **Automações** usa `202612030005_automations_user_tab_access.sql`. Administradores podem ativar regras para mover negociações à etapa Visita após uma tarefa “Agendar visita”, avançar para Proposta ao criar uma proposta e adicionar tarefas iniciais a leads/clientes em etapas definidas. As regras habilitadas são executadas em gatilhos do banco, na mesma transação da alteração que as dispara. A mesma migração cria o controle de acesso por usuário: em Configurações → Acesso → Permissões, administradores podem ocultar abas individualmente; os aliases Negociações/Funil e Mensagens/Comunicação compartilham a mesma permissão.

Análises consulta leads, negociações, responsáveis e equipes do Supabase, com filtros de período, conversões em visitas/propostas, volume por etapa e comparativo de equipes. A migração `202612030006_analytics_stage_tracking.sql` registra o histórico estruturado das mudanças de etapa; negócios já existentes começam a ter tempo de etapa contado a partir da aplicação da migração, sem inventar histórico anterior. O custo por lead não é estimado: só será calculado quando houver investimento real sincronizado por uma integração de marketing.

Marketing lista Google Ads, Meta Ads, Grupo OLX e Google Analytics 4, com os requisitos oficiais para cada conexão. Os botões de conexão permanecem desabilitados até existirem fluxos OAuth/API de servidor e as credenciais de cada provedor; não cole tokens nem chaves nessa tela ou em variáveis `VITE_*`. Google Ads exige developer token aprovado, Meta requer um aplicativo e permissões de anúncios/leads, e o Grupo OLX exige acesso e documentação de parceiro para a conta. Essas integrações ainda não sincronizam campanhas nem leads.

Agenda, alertas e conversas com a ANA ainda usam dados locais/de demonstração. A área Mensagens agora usa canais oficiais da Meta, mas só recebe e envia mensagens depois de aplicar a migração de comunicação, publicar as Edge Functions e concluir a configuração descrita abaixo.

## WhatsApp Business e Instagram Direct

A área Mensagens usa WhatsApp Cloud API por Embedded Signup v5 e Instagram Login para contas profissionais. O app precisa estar publicado em um domínio HTTPS e configurado como Tech Provider/Solution Partner quando exigido pela Meta. Para números que já usam o WhatsApp Business App, a coexistência oficial pode ser oferecida pelo fluxo v5 se a conta for elegível; a Meta usa uma verificação no aplicativo, não um leitor genérico de QR code.

1. Aplique `202612030004_meta_communications.sql` junto com as migrações anteriores.
2. No app Meta, configure WhatsApp Embedded Signup v5 e Instagram Login, cadastre o domínio HTTPS do CRM e os escopos necessários. Para Instagram, solicite `instagram_business_basic` e `instagram_business_manage_messages`; a Meta pode exigir revisão e acesso avançado para usuários externos à equipe de desenvolvimento.
3. Configure as variáveis públicas no `.env.local` (ou no ambiente de build do site):

   ```text
   VITE_META_APP_ID=
   VITE_META_WHATSAPP_CONFIG_ID=
   VITE_META_INSTAGRAM_REDIRECT_URI=https://SEU_DOMINIO/?instagram_oauth=1
   VITE_META_GRAPH_API_VERSION=v27.0
   ```

   O redirect URI deve ser exatamente o mesmo configurado no painel Meta e em `META_INSTAGRAM_REDIRECT_URI`.
4. No painel Supabase, cadastre como **Edge Function secrets** `META_APP_ID`, `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN`, `META_GRAPH_API_VERSION` e `META_INSTAGRAM_REDIRECT_URI`. Nunca use `VITE_` para o App Secret, tokens de acesso ou segredo de verificação.
5. Configure no painel Meta o webhook `https://SEU_PROJETO.supabase.co/functions/v1/meta-communications-webhook`, usando o mesmo token de verificação. Assine os eventos de mensagens e status do WhatsApp e o evento `messages` do Instagram. Para coexistência, habilite `smb_message_echoes` para receber mensagens enviadas pelo WhatsApp Business App; o histórico antigo (`history`) e a sincronização de contatos (`smb_app_state_sync`) ainda não são importados.
6. Publique as funções:

   ```bash
   npx supabase functions deploy link-meta-channel
   npx supabase functions deploy send-communication-message
   npx supabase functions deploy meta-communications-webhook --no-verify-jwt
   ```

   O webhook não usa JWT Supabase: ele valida `X-Hub-Signature-256` com o App Secret antes de processar qualquer payload. A função de envio exige uma sessão válida, perfil ativo na organização e permissão de criação em Mensagens.

Tokens ficam em tabela sem acesso para `anon`/`authenticated`, e as mensagens/conversas seguem RLS por organização e permissão. O envio de texto livre é bloqueado após a janela de atendimento de 24 horas; modelos aprovados para iniciar conversa ainda não estão implementados na interface. Mídias recebidas são registradas como indicação de tipo, sem baixar o arquivo. Conversas abertas atualizam a cada 15 segundos; **Atualizar** força uma consulta imediata.
