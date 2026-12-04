import { useState } from 'react'
import { BarChart3, Building2, ChevronDown, ExternalLink, Megaphone, Plug, ShieldCheck } from 'lucide-react'

const providers = [
  {
    id: 'google-ads',
    name: 'Google Ads',
    subtitle: 'Campanhas, investimento, leads e conversões.',
    icon: Megaphone,
    status: 'Aguardando configuração',
    statusType: 'pending',
    requirements: [
      'Conta Google Ads e conta de administrador, se aplicável.',
      'Projeto Google Cloud com a Google Ads API habilitada.',
      'OAuth 2.0 configurado e developer token aprovado pela Google.',
      'Customer ID da conta que será conectada.',
    ],
    capabilities: 'Consultar campanhas e métricas e, após autorização, relacionar leads do CRM às conversões.',
    setupUrl: 'https://developers.google.com/google-ads/api/docs/get-started/introduction',
    setupLabel: 'Documentação Google Ads API',
  },
  {
    id: 'meta-ads',
    name: 'Meta Ads',
    subtitle: 'Anúncios do Facebook e Instagram e leads de campanhas.',
    icon: Megaphone,
    status: 'Aguardando configuração',
    statusType: 'pending',
    requirements: [
      'Portfólio empresarial Meta e conta de anúncios.',
      'Aplicativo Meta com Marketing API e permissões aprovadas.',
      'OAuth com os ativos de anúncio e páginas autorizados.',
      'Webhooks de leads configurados, se desejar captura instantânea.',
    ],
    capabilities: 'Consultar campanhas e métricas; receber leads e associar sua origem às negociações no CRM.',
    setupUrl: 'https://developers.facebook.com/docs/marketing-apis/',
    setupLabel: 'Documentação Meta Marketing API',
  },
  {
    id: 'grupo-olx',
    name: 'Grupo OLX',
    subtitle: 'Portais e canais do Grupo OLX para imóveis e contatos.',
    icon: Building2,
    status: 'Acesso de parceiro necessário',
    statusType: 'pending',
    requirements: [
      'Conta comercial e produtos do Grupo OLX habilitados.',
      'Confirmar com o Grupo OLX o produto de integração disponível para sua conta.',
      'Obter documentação técnica, credenciais e ambiente de homologação do parceiro.',
    ],
    capabilities: 'A integração poderá publicar ou sincronizar imóveis e importar contatos, conforme os produtos e permissões habilitados pelo Grupo OLX.',
    setupUrl: 'https://www.grupoolx.com.br/',
    setupLabel: 'Portal do Grupo OLX',
  },
  {
    id: 'google-analytics',
    name: 'Google Analytics 4',
    subtitle: 'Atribuição e comportamento dos visitantes do site.',
    icon: BarChart3,
    status: 'Aguardando configuração',
    statusType: 'pending',
    requirements: [
      'Propriedade Google Analytics 4 do site.',
      'OAuth 2.0 e autorização de leitura da propriedade.',
      'Identificação segura de leads e eventos, respeitando consentimento e privacidade.',
    ],
    capabilities: 'Consultar origem, sessões e conversões atribuídas ao site, sem expor dados pessoais desnecessários.',
    setupUrl: 'https://developers.google.com/analytics/devguides/reporting/data/v1',
    setupLabel: 'Documentação Google Analytics Data API',
  },
] as const

export default function MarketingIntegrations() {
  const [expanded, setExpanded] = useState<string | null>(null)

  return <>
    <header className="page-header">
      <div><p className="eyebrow">Marketing</p><h2>Integrações de anúncios e aquisição</h2></div>
    </header>
    <div className="marketing-security-note"><ShieldCheck size={17} /><p>As contas ainda não estão conectadas. A conexão será feita por OAuth ou API oficial; tokens e credenciais não devem ser inseridos nesta tela nem armazenados no navegador.</p></div>
    <section className="marketing-provider-grid" aria-label="Provedores disponíveis">
      {providers.map((provider) => {
        const Icon = provider.icon
        const isExpanded = expanded === provider.id
        return <article className="panel marketing-provider-card" key={provider.id}>
          <div className="marketing-provider-heading">
            <span className="marketing-provider-icon"><Icon size={18} /></span>
            <div><h3>{provider.name}</h3><p>{provider.subtitle}</p></div>
          </div>
          <span className={`marketing-provider-status ${provider.statusType}`}>{provider.status}</span>
          <p className="marketing-provider-capability">{provider.capabilities}</p>
          <div className="marketing-provider-actions">
            <button type="button" className="secondary-button" aria-expanded={isExpanded} onClick={() => setExpanded(isExpanded ? null : provider.id)}>
              <Plug size={14} />{isExpanded ? 'Ocultar requisitos' : 'Ver requisitos'}<ChevronDown size={14} className={isExpanded ? 'rotated' : ''} />
            </button>
            <button type="button" className="primary-button" disabled title="A conexão real depende da configuração das credenciais e do fluxo OAuth/API oficial.">
              Conectar
            </button>
          </div>
          {isExpanded && <div className="marketing-provider-details">
            <strong>Para habilitar esta integração</strong>
            <ul>{provider.requirements.map((requirement) => <li key={requirement}>{requirement}</li>)}</ul>
            <a href={provider.setupUrl} target="_blank" rel="noreferrer">{provider.setupLabel}<ExternalLink size={12} /></a>
          </div>}
        </article>
      })}
    </section>
    <p className="marketing-integration-footnote">A interface prepara o catálogo e os requisitos. A conexão real e a sincronização de campanhas só serão ativadas após a configuração dos aplicativos, permissões e credenciais de servidor de cada provedor.</p>
  </>
}
