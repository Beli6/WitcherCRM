export default function CRMIAPlatform() {
  const stages = [
    'Novo Lead',
    'Contato Iniciado',
    'Qualificado',
    'Negociação',
    'Fechado'
  ];

  const leads = [
    {
      id: 1,
      name: 'Carlos Henrique',
      stage: 'Novo Lead',
      source: 'Instagram Ads',
      sla: '3 min restantes',
      temperature: 'Quente'
    },
    {
      id: 2,
      name: 'Fernanda Lima',
      stage: 'Qualificado',
      source: 'Marketplace',
      sla: '10 min restantes',
      temperature: 'Morno'
    },
    {
      id: 3,
      name: 'Julio César',
      stage: 'Negociação',
      source: 'Google Ads',
      sla: '2h restantes',
      temperature: 'Muito Quente'
    }
  ];

  const automationExamples = [
    'Lead entrou → IA envia mensagem automática',
    'Lead sem resposta por 30 min → Reativação automática',
    'Lead clicou no link 3x → Prioridade máxima',
    'Lead avançou no funil → Criar tarefa para corretor'
  ];

  const aiSuggestions = [
    'Cliente demonstrou interesse alto. Sugestão: enviar prova social.',
    'Melhor horário para contato: entre 19h e 22h.',
    'Lead veio de campanha com alta conversão.',
    'Probabilidade estimada de fechamento: 72%.'
  ];

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 p-6">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-4xl font-bold">CRM IA Operacional</h1>
          <p className="text-zinc-400 mt-2">
            Plataforma integrada de CRM, IA, automação e marketing.
          </p>
        </div>

        <div className="flex gap-3">
          <button className="bg-white text-black px-4 py-2 rounded-2xl font-semibold hover:opacity-90 transition">
            Novo Lead
          </button>

          <button className="bg-zinc-800 px-4 py-2 rounded-2xl hover:bg-zinc-700 transition">
            Configurações
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-8">
        <div className="bg-zinc-900 rounded-3xl p-5 border border-zinc-800">
          <p className="text-zinc-400">Leads Hoje</p>
          <h2 className="text-3xl font-bold mt-2">184</h2>
        </div>

        <div className="bg-zinc-900 rounded-3xl p-5 border border-zinc-800">
          <p className="text-zinc-400">Conversão</p>
          <h2 className="text-3xl font-bold mt-2">21%</h2>
        </div>

        <div className="bg-zinc-900 rounded-3xl p-5 border border-zinc-800">
          <p className="text-zinc-400">SLA Médio</p>
          <h2 className="text-3xl font-bold mt-2">4min</h2>
        </div>

        <div className="bg-zinc-900 rounded-3xl p-5 border border-zinc-800">
          <p className="text-zinc-400">ROI Campanhas</p>
          <h2 className="text-3xl font-bold mt-2">312%</h2>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 mb-8">
        <div className="lg:col-span-3 bg-zinc-900 rounded-3xl p-6 border border-zinc-800 overflow-auto">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-2xl font-semibold">Funil de Vendas</h2>
            <button className="bg-zinc-800 px-4 py-2 rounded-xl hover:bg-zinc-700 transition">
              Personalizar Funil
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-5 gap-4 min-w-[1100px]">
            {stages.map((stage) => (
              <div key={stage} className="bg-zinc-950 rounded-2xl p-4 border border-zinc-800 min-h-[420px]">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-bold text-lg">{stage}</h3>
                  <span className="text-xs bg-zinc-800 px-2 py-1 rounded-full">
                    {leads.filter((lead) => lead.stage === stage).length}
                  </span>
                </div>

                <div className="space-y-4">
                  {leads
                    .filter((lead) => lead.stage === stage)
                    .map((lead) => (
                      <div
                        key={lead.id}
                        className="bg-zinc-900 border border-zinc-700 rounded-2xl p-4 hover:border-white transition cursor-pointer"
                      >
                        <div className="flex items-center justify-between mb-2">
                          <h4 className="font-semibold">{lead.name}</h4>
                          <span className="text-xs bg-zinc-800 px-2 py-1 rounded-full">
                            {lead.temperature}
                          </span>
                        </div>

                        <p className="text-sm text-zinc-400 mb-2">
                          Origem: {lead.source}
                        </p>

                        <div className="bg-zinc-800 rounded-xl px-3 py-2 text-sm">
                          SLA: {lead.sla}
                        </div>

                        <div className="mt-4 flex gap-2 flex-wrap">
                          <button className="bg-white text-black px-3 py-1 rounded-lg text-sm font-semibold">
                            Abrir
                          </button>

                          <button className="bg-zinc-800 px-3 py-1 rounded-lg text-sm">
                            IA
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-zinc-900 rounded-3xl p-6 border border-zinc-800">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-2xl font-semibold">IA Comercial</h2>
            <div className="w-3 h-3 rounded-full bg-green-500" />
          </div>

          <div className="space-y-4">
            {aiSuggestions.map((item, index) => (
              <div
                key={index}
                className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 text-sm text-zinc-300"
              >
                {item}
              </div>
            ))}
          </div>

          <div className="mt-6">
            <textarea
              className="w-full bg-zinc-950 border border-zinc-800 rounded-2xl p-4 min-h-[140px] outline-none"
              placeholder="Digite instruções para a IA..."
            />

            <button className="w-full mt-4 bg-white text-black py-3 rounded-2xl font-semibold hover:opacity-90 transition">
              Executar Automação
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
        <div className="bg-zinc-900 rounded-3xl p-6 border border-zinc-800">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-2xl font-semibold">Cadastro de Clientes</h2>
            <button className="bg-zinc-800 px-4 py-2 rounded-xl hover:bg-zinc-700 transition">
              Novo Cadastro
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <input
              className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 outline-none"
              placeholder="Nome"
            />

            <input
              className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 outline-none"
              placeholder="Telefone"
            />

            <input
              className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 outline-none"
              placeholder="Email"
            />

            <input
              className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 outline-none"
              placeholder="Origem do Lead"
            />
          </div>

          <textarea
            className="w-full mt-4 bg-zinc-950 border border-zinc-800 rounded-2xl p-4 min-h-[140px] outline-none"
            placeholder="Observações do cliente"
          />

          <button className="mt-4 bg-white text-black px-6 py-3 rounded-2xl font-semibold hover:opacity-90 transition">
            Salvar Cliente
          </button>
        </div>

        <div className="bg-zinc-900 rounded-3xl p-6 border border-zinc-800">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-2xl font-semibold">Automações</h2>
            <button className="bg-zinc-800 px-4 py-2 rounded-xl hover:bg-zinc-700 transition">
              Criar Regra
            </button>
          </div>

          <div className="space-y-4">
            {automationExamples.map((automation, index) => (
              <div
                key={index}
                className="bg-zinc-950 border border-zinc-800 rounded-2xl p-4 flex items-center justify-between"
              >
                <span>{automation}</span>

                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-green-500" />
                  <span className="text-sm text-zinc-400">Ativo</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="bg-zinc-900 rounded-3xl p-6 border border-zinc-800">
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-2xl font-semibold">Central de Mensagens</h2>

          <div className="flex gap-2">
            <button className="bg-zinc-800 px-4 py-2 rounded-xl hover:bg-zinc-700 transition">
              WhatsApp
            </button>

            <button className="bg-zinc-800 px-4 py-2 rounded-xl hover:bg-zinc-700 transition">
              Instagram
            </button>

            <button className="bg-zinc-800 px-4 py-2 rounded-xl hover:bg-zinc-700 transition">
              Email
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="bg-zinc-950 rounded-2xl border border-zinc-800 p-4 h-[400px] overflow-auto">
            <h3 className="font-semibold mb-4">Conversas</h3>

            <div className="space-y-3">
              {['Carlos Henrique', 'Fernanda Lima', 'Julio César'].map((name, index) => (
                <div
                  key={index}
                  className="bg-zinc-900 rounded-xl p-3 border border-zinc-800 hover:border-white transition cursor-pointer"
                >
                  <p className="font-medium">{name}</p>
                  <p className="text-sm text-zinc-400 truncate">
                    Última mensagem enviada...
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-2 bg-zinc-950 rounded-2xl border border-zinc-800 p-4 flex flex-col h-[400px]">
            <div className="flex-1 overflow-auto space-y-4 mb-4">
              <div className="bg-zinc-800 rounded-2xl p-4 max-w-[70%]">
                Olá, tenho interesse no produto.
              </div>

              <div className="bg-white text-black rounded-2xl p-4 max-w-[70%] ml-auto">
                Perfeito. Posso te mostrar os detalhes e o link com a oferta atual.
              </div>
            </div>

            <div className="flex gap-3">
              <input
                className="flex-1 bg-zinc-900 border border-zinc-800 rounded-2xl p-4 outline-none"
                placeholder="Digite uma mensagem"
              />

              <button className="bg-white text-black px-6 rounded-2xl font-semibold">
                Enviar
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="mt-8 bg-zinc-900 rounded-3xl p-6 border border-zinc-800">
        <h2 className="text-2xl font-semibold mb-4">Arquitetura Recomendada</h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
          <div className="bg-zinc-950 rounded-2xl p-4 border border-zinc-800">
            <h3 className="font-semibold mb-2">Frontend</h3>
            <p className="text-zinc-400">
              React + Next.js + TailwindCSS + Framer Motion.
            </p>
          </div>

          <div className="bg-zinc-950 rounded-2xl p-4 border border-zinc-800">
            <h3 className="font-semibold mb-2">Backend</h3>
            <p className="text-zinc-400">
              Node.js + Prisma + PostgreSQL + Redis.
            </p>
          </div>

          <div className="bg-zinc-950 rounded-2xl p-4 border border-zinc-800">
            <h3 className="font-semibold mb-2">IA</h3>
            <p className="text-zinc-400">
              OpenAI API + embeddings + automações contextuais.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
