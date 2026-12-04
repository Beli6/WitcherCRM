import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { AuthProfileContext } from './AuthProfileContext'

type Profile = {
  id: string
  organization_id: string | null
  full_name: string
  email: string
  phone: string
  avatar_path: string | null
  role: string
  active: boolean
  approved_at: string | null
}

export default function AuthGate({ children }: { children: ReactNode }) {
  const client = supabase
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const [loginError, setLoginError] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [requestEmail, setRequestEmail] = useState('')
  const [organizationName, setOrganizationName] = useState('Quintal Carioca Imóveis')
  const [requestName, setRequestName] = useState('')
  const [profileName, setProfileName] = useState('')
  const [profilePhone, setProfilePhone] = useState('')
  const [requestPhone, setRequestPhone] = useState('')
  const [requestRole, setRequestRole] = useState('broker')
  const [requestProvider, setRequestProvider] = useState<'email' | 'google'>('email')
  const [requestSent, setRequestSent] = useState(false)
  const [showRequestForm, setShowRequestForm] = useState(false)
  const [working, setWorking] = useState(false)
  const [avatarUrl, setAvatarUrl] = useState('')
  const [avatarUploading, setAvatarUploading] = useState(false)
  const avatarInputRef = useRef<HTMLInputElement>(null)
  const organizationId = import.meta.env.VITE_SUPABASE_ORGANIZATION_ID as string | undefined
  const hasVerifiedIdentity = Boolean(session?.user.email_confirmed_at
    || session?.user.app_metadata.provider === 'google'
    || session?.user.identities?.some((identity) => identity.provider === 'google'))

  useEffect(() => {
    if (!client) return
    let active = true
    client.auth.getSession().then(({ data, error }) => {
      if (!active) return
      if (error) setLoginError(error.message)
      setSession(data.session)
      setLoading(false)
    })
    const { data: { subscription } } = client.auth.onAuthStateChange((eventName, nextSession) => {
      setSession(nextSession)
      setProfile(null)
      setLoading(false)
      setLoginError('')
      if (eventName === 'SIGNED_IN') {
        void client.rpc('record_system_event', {
          action_value: 'authentication_signed_in',
          resource_type_value: 'authentication',
          old_values_value: {},
          new_values_value: { provider: nextSession?.user.app_metadata.provider || 'unknown' },
          metadata_value: { email: nextSession?.user.email || '' },
          source_value: 'auth',
        })
      } else if (eventName === 'SIGNED_OUT') {
        void client.rpc('record_system_event', {
          action_value: 'authentication_signed_out',
          resource_type_value: 'authentication',
          old_values_value: {},
          new_values_value: {},
          metadata_value: {},
          source_value: 'auth',
        })
      }
    })
    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [client])

  useEffect(() => {
    if (!client || !session?.user || !hasVerifiedIdentity) {
      setProfile(null)
      setLoading(false)
      return
    }
    let active = true
    setLoading(true)
    client.from('profiles').select('id, organization_id, full_name, email, phone, avatar_path, role, active, approved_at').eq('id', session.user.id).maybeSingle()
      .then(({ data, error }) => {
        if (!active) return
        if (error) setLoginError(`Não foi possível consultar seu perfil: ${error.message}`)
        setProfile(data as Profile | null)
        setProfileName(data?.full_name || '')
        setProfilePhone(data?.phone || '')
        setLoading(false)
      })
    return () => { active = false }
  }, [client, session, hasVerifiedIdentity])

  useEffect(() => {
    if (!client || !profile?.avatar_path) {
      setAvatarUrl('')
      return
    }
    let active = true
    client.storage.from('profile-avatars').createSignedUrl(profile.avatar_path, 3600)
      .then(({ data, error }) => {
        if (!active) return
        if (error) setLoginError(`Não foi possível carregar sua foto de perfil: ${error.message}`)
        else setAvatarUrl(data.signedUrl)
      })
    return () => { active = false }
  }, [client, profile?.avatar_path])

  if (!client) {
    return <div className="auth-screen" role="alert"><div className="auth-card">
      <p className="eyebrow">Configuração necessária</p><h1>Acesso indisponível</h1>
      <p className="auth-subtitle">Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY para habilitar o login e acessar o Witcher CRM.</p>
    </div></div>
  }

  const signIn = async (event: FormEvent) => {
    event.preventDefault()
    setWorking(true)
    setLoginError('')
    const { error } = await client.auth.signInWithPassword({ email, password })
    if (error) setLoginError(error.message)
    else void client.rpc('record_system_event', {
      action_value: 'login',
      resource_type_value: 'authentication',
      old_values_value: {},
      new_values_value: { method: 'email_password' },
      metadata_value: { email: email.trim().toLowerCase() },
      source_value: 'app',
    })
    setWorking(false)
  }

  const googleSignIn = async () => {
    setWorking(true)
    setLoginError('')
    const { error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    })
    if (error) setLoginError(error.message)
    setWorking(false)
  }

  const requestAccess = async (event: FormEvent) => {
    event.preventDefault()
    if (!requestName.trim() || !requestEmail.trim() || !requestPhone.trim()) {
      setLoginError('Informe nome completo, e-mail e telefone para solicitar acesso.')
      return
    }
    if (!organizationId) {
      setLoginError('Configure VITE_SUPABASE_ORGANIZATION_ID para receber solicitações de acesso.')
      return
    }
    setWorking(true)
    setLoginError('')
    const { error } = await client.from('access_requests').insert({
      organization_id: organizationId,
      full_name: requestName.trim(),
      email: requestEmail.trim().toLowerCase(),
      phone: requestPhone.trim(),
      sign_in_provider: requestProvider,
      requested_role: requestRole,
    })
    if (error) setLoginError(error.message)
    else setRequestSent(true)
    setWorking(false)
  }

  const bootstrap = async (event: FormEvent) => {
    event.preventDefault()
    setWorking(true)
    setLoginError('')
    const { error } = await client.rpc('bootstrap_organization', { org_name: organizationName })
    if (error) setLoginError(error.message)
    else {
      const { data } = await client.from('profiles').select('id, organization_id, full_name, email, phone, avatar_path, role, active, approved_at').eq('id', session!.user.id).maybeSingle()
      setProfile(data as Profile | null)
      setProfileName(data?.full_name || '')
      setProfilePhone(data?.phone || '')
    }
    setWorking(false)
  }

  const completeProfile = async (event: FormEvent) => {
    event.preventDefault()
    if (!client || !session?.user || !profileName.trim() || !profilePhone.trim()) {
      setLoginError('Informe nome completo e telefone para continuar.')
      return
    }
    setWorking(true)
    setLoginError('')
    const fullName = profileName.trim()
    const phone = profilePhone.trim()
    const { error } = await client.from('profiles').update({ full_name: fullName, phone }).eq('id', session.user.id)
    if (error) setLoginError(error.message)
    else setProfile((current) => current ? { ...current, full_name: fullName, phone } : current)
    setWorking(false)
  }

  const uploadAvatar = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !client || !session?.user || avatarUploading) return
    const extensions: Record<string, string> = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
      'image/avif': 'avif',
    }
    if (!extensions[file.type]) {
      setLoginError('A foto deve estar no formato JPG, PNG, WebP ou AVIF.')
      return
    }
    if (file.size === 0 || file.size > 10 * 1024 * 1024) {
      setLoginError('A foto deve ter tamanho entre 1 byte e 10 MB.')
      return
    }

    setAvatarUploading(true)
    setLoginError('')
    const oldPath = profile?.avatar_path
    const path = `${session.user.id}/${crypto.randomUUID()}.${extensions[file.type]}`
    const { error: uploadError } = await client.storage.from('profile-avatars').upload(path, file, {
      contentType: file.type,
      upsert: false,
    })
    if (uploadError) {
      setLoginError(uploadError.message)
      setAvatarUploading(false)
      return
    }

    const { error: profileError } = await client.from('profiles')
      .update({ avatar_path: path })
      .eq('id', session.user.id)
    if (profileError) {
      const { error: cleanupError } = await client.storage.from('profile-avatars').remove([path])
      setLoginError(cleanupError
        ? `${profileError.message} A foto enviada também não pôde ser removida: ${cleanupError.message}`
        : profileError.message)
      setAvatarUploading(false)
      return
    }

    setProfile((current) => current ? { ...current, avatar_path: path } : current)
    if (oldPath) {
      const { error: cleanupError } = await client.storage.from('profile-avatars').remove([oldPath])
      if (cleanupError) setLoginError(`Foto atualizada, mas a foto anterior não pôde ser removida: ${cleanupError.message}`)
    }
    setAvatarUploading(false)
  }

  const signOut = async () => {
    await client!.rpc('record_system_event', {
      action_value: 'logout',
      resource_type_value: 'authentication',
      old_values_value: {},
      new_values_value: {},
      metadata_value: {},
      source_value: 'app',
    })
    const { error } = await client!.auth.signOut()
    if (error) setLoginError(error.message)
  }

  if (loading) return <div className="auth-screen"><p>Conectando ao Supabase…</p></div>
  if (!session) return <div className="auth-screen"><div className="auth-card">
    <p className="eyebrow">Quintal Carioca Imóveis</p><h1>Acessar o Witcher CRM</h1>
    <p className="auth-subtitle">Entre com seu e-mail ou continue com Google.</p>
    <form onSubmit={signIn} className="auth-form">
      <label>E-mail<input type="email" required autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
      <label>Senha<input type="password" required autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
      <button className="primary-button" disabled={working}>{working ? 'Aguarde…' : 'Entrar'}</button>
    </form>
    <button className="secondary-button auth-google" disabled={working} onClick={googleSignIn}>Continuar com Google</button>
    <button className="auth-link" onClick={() => setShowRequestForm((value) => !value)}>Solicitar acesso à imobiliária</button>
    {showRequestForm && (requestSent ? <p className="auth-success">Solicitação registrada. A administração revisará seu pedido.</p> : <form onSubmit={requestAccess} className="auth-form request-form">
      <label>Nome completo<input required value={requestName} onChange={(event) => setRequestName(event.target.value)} /></label>
      <label>E-mail<input type="email" required autoComplete="email" value={requestEmail} onChange={(event) => setRequestEmail(event.target.value)} /></label>
      <label>Telefone<input type="tel" required autoComplete="tel" value={requestPhone} onChange={(event) => setRequestPhone(event.target.value)} /></label>
      <label>Método de acesso<select value={requestProvider} onChange={(event) => setRequestProvider(event.target.value as 'email' | 'google')}><option value="email">E-mail</option><option value="google">Google</option></select></label>
      <label>Cargo solicitado<select value={requestRole} onChange={(event) => setRequestRole(event.target.value)}><option value="broker">Corretor</option><option value="manager">Gerente</option><option value="admin">Administrativo</option><option value="collaborator">Colaborador</option></select></label>
      <p className="auth-data-notice">Nome, e-mail e telefone serão compartilhados com os membros da imobiliária para identificação e contato. A foto de perfil poderá ser adicionada após a aprovação.</p>
      <button className="primary-button" disabled={working}>Enviar solicitação</button>
    </form>)}
    {loginError && <p className="auth-error">{loginError}</p>}
  </div></div>

  if (!hasVerifiedIdentity) return <div className="auth-screen"><div className="auth-card">
    <p className="eyebrow">Confirmação de e-mail</p><h1>Confirme seu endereço</h1>
    <p className="auth-subtitle">Confirme o endereço pelo link enviado no convite antes de acessar o CRM. Como alternativa, entre usando uma conta Google.</p>
    <button className="secondary-button auth-google" onClick={googleSignIn} disabled={working}>Continuar com Google</button>
    <button className="auth-link" onClick={signOut}>Sair</button>
    {loginError && <p className="auth-error">{loginError}</p>}
  </div></div>

  if (!profile) return <div className="auth-screen"><div className="auth-card">
    <p className="eyebrow">Configuração inicial</p><h1>Criar organização</h1>
    <p className="auth-subtitle">Somente um e-mail previamente autorizado pela administração pode inicializar a organização e receber o perfil Executivo.</p>
    <form onSubmit={bootstrap} className="auth-form"><label>Nome da imobiliária<input required value={organizationName} onChange={(event) => setOrganizationName(event.target.value)} /></label><button className="primary-button" disabled={working}>Inicializar organização</button></form>
    <button className="auth-link" onClick={signOut}>Sair</button>
    {loginError && <p className="auth-error">{loginError}</p>}
  </div></div>

  if (!profile.active || !profile.approved_at) return <div className="auth-screen"><div className="auth-card">
    <p className="eyebrow">Acesso pendente</p><h1>Aguardando liberação</h1><p className="auth-subtitle">Sua conta ainda não tem aprovação administrativa. Entre em contato com a administração da imobiliária.</p><button className="secondary-button auth-google" onClick={signOut}>Sair</button>{loginError && <p className="auth-error">{loginError}</p>}
  </div></div>

  if (!profile.full_name.trim() || !profile.phone.trim()) return <div className="auth-screen"><div className="auth-card">
    <p className="eyebrow">Perfil da imobiliária</p><h1>Complete seus dados</h1>
    <p className="auth-subtitle">Nome e telefone são compartilhados somente com membros da sua imobiliária para identificação e contato.</p>
    <form onSubmit={completeProfile} className="auth-form">
      <label>Nome completo<input required autoComplete="name" value={profileName} onChange={(event) => setProfileName(event.target.value)} /></label>
      <label>Telefone<input type="tel" required autoComplete="tel" value={profilePhone} onChange={(event) => setProfilePhone(event.target.value)} /></label>
      <button className="primary-button" disabled={working}>{working ? 'Salvando…' : 'Salvar e continuar'}</button>
    </form>
    <button className="auth-link" onClick={signOut}>Sair</button>
    {loginError && <p className="auth-error">{loginError}</p>}
  </div></div>

  return <AuthProfileContext.Provider value={{
    fullName: profile.full_name || session.user.email || '',
    email: session.user.email || '',
    role: profile.role,
    avatarUrl,
    chooseAvatar: () => avatarInputRef.current?.click(),
    signOut,
  }}>
    {profile.role !== 'ceo' && profile.role !== 'admin' && <div className="permission-banner">Acesso autenticado como {profile.role}. O banco valida as permissões em cada operação.</div>}
    {children}
    <input ref={avatarInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={uploadAvatar} disabled={avatarUploading} style={{ display: 'none' }} />
  </AuthProfileContext.Provider>
}
