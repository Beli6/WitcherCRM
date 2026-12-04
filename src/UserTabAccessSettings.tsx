import { useEffect, useState } from 'react'
import { LockKeyhole } from 'lucide-react'
import { tabAccessGroups, type TabAccessKey } from './accessTabs'
import { supabase } from './lib/supabase'

type UserOption = { id: string; full_name: string; email: string; role: string }

export default function UserTabAccessSettings({ organizationId }: { organizationId: string }) {
  const [users, setUsers] = useState<UserOption[]>([])
  const [selectedUserId, setSelectedUserId] = useState('')
  const [disabledTabs, setDisabledTabs] = useState<Partial<Record<string, TabAccessKey[]>>>({})
  const [savingKey, setSavingKey] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const client = supabase
    if (!client || !organizationId) {
      setLoading(false)
      setError('Configure o Supabase para gerenciar acessos individuais.')
      return
    }
    let active = true
    const load = async () => {
      const [usersResult, accessResult] = await Promise.all([
        client.from('profiles').select('id, full_name, email, role').eq('organization_id', organizationId).eq('active', true).order('full_name'),
        client.from('user_tab_access').select('profile_id, tab_key, can_access').eq('organization_id', organizationId),
      ])
      if (!active) return
      if (usersResult.error) setError(usersResult.error.message)
      else {
        const loadedUsers = (usersResult.data || []) as UserOption[]
        setUsers(loadedUsers)
        setSelectedUserId((current) => current || loadedUsers[0]?.id || '')
      }
      if (accessResult.error) setError(accessResult.error.message)
      else {
        const blocked: Partial<Record<string, TabAccessKey[]>> = {}
        for (const row of accessResult.data || []) {
          if (!row.can_access && tabAccessGroups.some((item) => item.key === row.tab_key)) {
            const key = row.tab_key as TabAccessKey
            blocked[row.profile_id] = [...(blocked[row.profile_id] || []), key]
          }
        }
        setDisabledTabs(blocked)
      }
      setLoading(false)
    }
    void load()
    return () => { active = false }
  }, [organizationId])

  const selectedUser = users.find((user) => user.id === selectedUserId)

  const changeAccess = async (tabKey: TabAccessKey, canAccess: boolean) => {
    if (!supabase || !selectedUser) return
    const key = `${selectedUser.id}:${tabKey}`
    setSavingKey(key)
    setError('')
    const { data: userData, error: userError } = await supabase.auth.getUser()
    if (userError || !userData.user) {
      setError(userError?.message || 'Sessão não encontrada.')
      setSavingKey('')
      return
    }
    const { error: saveError } = await supabase.from('user_tab_access').upsert({
      organization_id: organizationId,
      profile_id: selectedUser.id,
      tab_key: tabKey,
      can_access: canAccess,
      updated_by: userData.user.id,
    }, { onConflict: 'organization_id,profile_id,tab_key' })
    if (saveError) setError(saveError.message)
    else {
      setDisabledTabs((current) => {
        const denied = new Set(current[selectedUser.id] || [])
        if (canAccess) denied.delete(tabKey)
        else denied.add(tabKey)
        return { ...current, [selectedUser.id]: [...denied] }
      })
    }
    setSavingKey('')
  }

  return <section className="user-tab-access">
    <header className="admin-settings-heading user-tab-access-heading">
      <div><p className="eyebrow">Acesso individual</p><h3>Abas disponíveis por usuário</h3><p>Defina quais áreas cada membro poderá abrir. A restrição também é aplicada às permissões de dados de imóveis, clientes e negociações.</p></div>
    </header>
    {error && <div className="settings-error" role="alert">{error}</div>}
    {loading && <p className="settings-loading">Carregando usuários e acessos…</p>}
    {!loading && users.length === 0 && !error && <p className="empty-team">Não há usuários ativos nesta imobiliária.</p>}
    {users.length > 0 && <>
      <label className="user-tab-select">Usuário
        <select value={selectedUserId} onChange={(event) => setSelectedUserId(event.target.value)}>
          {users.map((user) => <option key={user.id} value={user.id}>{user.full_name || user.email} · {user.email}</option>)}
        </select>
      </label>
      {selectedUser && <div className="user-tab-grid">
        {tabAccessGroups.map((tab) => {
          const blocked = (disabledTabs[selectedUser.id] || []).includes(tab.key)
          const protectedSettings = (selectedUser.role === 'ceo' || selectedUser.role === 'admin') && tab.key === 'settings'
          const rowKey = `${selectedUser.id}:${tab.key}`
          return <label className="user-tab-toggle" key={tab.key}>
            <span><strong>{tab.label}</strong>{protectedSettings && <small><LockKeyhole size={12} /> Mantida para evitar bloqueio administrativo</small>}</span>
            <input
              type="checkbox"
              checked={protectedSettings || !blocked}
              disabled={protectedSettings || savingKey === rowKey}
              onChange={(event) => void changeAccess(tab.key, event.target.checked)}
              aria-label={`Permitir ${tab.label} para ${selectedUser.full_name || selectedUser.email}`}
            />
          </label>
        })}
      </div>}
    </>}
  </section>
}
