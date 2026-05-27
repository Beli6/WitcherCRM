# Witcher CRM

CRM imobiliário construído com React, TypeScript e Vite.

## Desenvolvimento local

```bash
npm install
npm run dev
```

`npm run build` compila e gera a versão de produção; `npm run lint` executa o Oxlint.

## Supabase

O modo sem Supabase é apenas uma demonstração local. Para autenticação, equipes, solicitações de acesso e configurações compartilhadas:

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

O cadastro de um imóvel libera a galeria de mídia depois que os dados básicos são salvos. A migração `202612030001_verified_profiles_media_access.sql` restringe a leitura da mídia às permissões do imóvel, exige e-mail confirmado ou identidade Google verificada para operações autenticadas e cria o bucket privado de fotos de perfil. Nome, e-mail, telefone e foto podem ser vistos por membros da mesma imobiliária; cada usuário pode alterar a própria foto no botão de perfil.

O primeiro acesso apresenta um guia das abas e ações principais. A conclusão fica salva no perfil Supabase e não volta a aparecer; no modo local de demonstração, a preferência fica salva neste navegador. Para usar confirmação por e-mail, mantenha a confirmação de e-mail habilitada nas configurações de autenticação do Supabase. O login Google exige configurar o provedor no painel e a URL de callback.

As Edge Functions usam a versão exata `@supabase/supabase-js@2.120.0` no import remoto, em alinhamento com a versão travada no `package-lock.json`.

O botão “Publicar no site” registra a autorização de publicação no banco. Ele **não publica nem sincroniza** com um site, portal ou endpoint XML/API: cada canal externo exige uma integração implementada, credenciais e homologação próprias.

O módulo de Filas usa a migração `202612020003_distribution_queues.sql`. Ela persiste filas, membros e equipes, presença/check-in, filtros por origem e bairro, horários, prioridades, estratégias (rodízio, peso, menor carga e manual), ofertas com aceite, tentativas e auditoria. Leads criados na aba Clientes acionam as filas automáticas compatíveis; a ação manual de distribuição e a recusa de uma oferta também passam pelo motor SQL, que valida disponibilidade, limites, exclusões, elegibilidade e contingência.

Ofertas com prazo são reprocessadas quando um administrador usa “Processar expiradas” na tela Filas; a migração não instala um agendador Supabase, então o vencimento ainda não é processado em segundo plano sem atividade na aplicação. A primeira versão do motor cobre apenas leads/negociações e canais registrados como origem do lead. Filas de imóveis e mensagens, integrações reais de WhatsApp/IA, gatilhos de SLA/etapa, histórico visual detalhado, prioridade por cliente recorrente/dono do imóvel e publicação de canais externos continuam pendentes. Não são apresentados como ativos.

Agenda, mensagens, alertas e conversas com a ANA ainda usam dados locais/de demonstração. SLAs operacionais, automações reais e analytics de comunicação também dependem de implementação e conexão de seus serviços; as páginas de configuração não ativam integrações por si mesmas.
