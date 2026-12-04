import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react'
import { ArrowDown, ArrowUp, ImagePlus, LoaderCircle, Star, Trash2, Upload, Video } from 'lucide-react'
import { supabase } from './lib/supabase'

type PropertyMedia = {
  id: string
  property_id: string
  storage_path: string
  media_type: 'photo' | 'video'
  content_hash: string
  valid: boolean
  processed: boolean
  validation_note: string
  sort_order: number
  is_primary: boolean
  url?: string
}

type Props = {
  propertyId: string
  onChanged?: () => void
  initialFiles?: File[]
  onInitialFilesProcessed?: () => void
}

const acceptedMimeTypes = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/avif',
  'video/mp4', 'video/quicktime', 'video/webm',
])
const maxFileSize = 100 * 1024 * 1024

function hashFile(file: File) {
  return file.arrayBuffer().then((buffer) =>
    crypto.subtle.digest('SHA-256', buffer).then((digest) =>
      Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join(''),
    ),
  )
}

export default function PropertyMediaManager({ propertyId, onChanged, initialFiles = [], onInitialFilesProcessed }: Props) {
  const [media, setMedia] = useState<PropertyMedia[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [replaceTarget, setReplaceTarget] = useState<PropertyMedia | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const initialFilesStarted = useRef(false)

  const loadMedia = useCallback(async () => {
    if (!supabase) { setLoading(false); return }
    const { data, error: queryError } = await supabase.from('property_media')
      .select('id, property_id, storage_path, media_type, content_hash, valid, processed, validation_note, sort_order, is_primary')
      .eq('property_id', propertyId)
      .order('sort_order', { ascending: true })
    if (queryError) { setError(queryError.message); setLoading(false); return }
    const results = await Promise.all((data || []).map(async (item) => {
      const { data: signed, error: signError } = await supabase!.storage.from('property-media').createSignedUrl(item.storage_path, 3600)
      if (signError) setError(signError.message)
      return { ...item, url: signed?.signedUrl } as PropertyMedia
    }))
    setMedia(results)
    setLoading(false)
  }, [propertyId])

  useEffect(() => {
    void loadMedia()
  }, [loadMedia])

  const uploadFiles = async (files: FileList | File[], replacement?: PropertyMedia) => {
    if (busy) return
    if (!supabase) {
      setError('Configure o Supabase para enviar e armazenar fotos e vídeos.')
      return
    }
    const batch = Array.from(files)
    if (!batch.length) return
    setBusy(true); setError(''); setNotice('')
    setProgress({ done: 0, total: batch.length })
    const problems: string[] = []
    let uploaded = 0
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser()
      if (userError || !userData.user) throw new Error(userError?.message || 'Sessão não encontrada.')
      const { data: profile, error: profileError } = await supabase.from('profiles')
        .select('organization_id').eq('id', userData.user.id).single()
      if (profileError || !profile?.organization_id) throw new Error(profileError?.message || 'Organização do usuário não encontrada.')

      for (const [index, file] of batch.entries()) {
        try {
          if (!acceptedMimeTypes.has(file.type)) throw new Error('Formato não permitido. Use JPG, PNG, WebP, AVIF, MP4, MOV ou WebM.')
          if (file.size > maxFileSize) throw new Error('O arquivo ultrapassa o limite de 100 MB.')
          if (file.size === 0) throw new Error('O arquivo está vazio.')
          const contentHash = await hashFile(file)
          if (media.some((item) => item.content_hash === contentHash)) throw new Error('Arquivo duplicado: este conteúdo já está vinculado ao imóvel.')
          const type = file.type.startsWith('video/') ? 'video' : 'photo'
          if (replacement && replacement.media_type !== type) throw new Error('A substituição deve manter o mesmo tipo de mídia.')
          const objectPath = `${propertyId}/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`
          const { error: storageError } = await supabase.storage.from('property-media')
            .upload(objectPath, file, { contentType: file.type, upsert: false })
          if (storageError) throw storageError

          const { data: inserted, error: insertError } = await supabase.from('property_media').insert({
            organization_id: profile.organization_id,
            property_id: propertyId,
            storage_path: objectPath,
            media_type: type,
            content_hash: contentHash,
            valid: false,
            processed: false,
            validation_note: '',
            created_by: userData.user.id,
          }).select('id').single()
          if (insertError || !inserted) {
            await supabase.storage.from('property-media').remove([objectPath])
            throw new Error(insertError?.message || 'Não foi possível registrar a mídia.')
          }

          const { data: validation, error: validationError } = await supabase.functions.invoke('validate-property-media', { body: { mediaId: inserted.id } })
          if (validationError) problems.push(`${file.name}: ${validation?.error || validationError.message}`)
          else {
            if (replacement) {
              if (replacement.is_primary && type === 'photo') {
                const { error: primaryError } = await supabase.rpc('set_property_media_primary', {
                  target_property: propertyId, target_media: inserted.id,
                })
                if (primaryError) throw primaryError
              }
              const { error: deleteRowError } = await supabase.from('property_media').delete().eq('id', replacement.id)
              if (deleteRowError) problems.push(`${file.name}: substituição enviada; mídia anterior não removida (${deleteRowError.message}).`)
              else {
                const { error: deleteFileError } = await supabase.storage.from('property-media').remove([replacement.storage_path])
                if (deleteFileError) problems.push(`${file.name}: substituição concluída; arquivo antigo não foi removido (${deleteFileError.message}).`)
              }
            }
            uploaded += 1
          }
        } catch (caught) {
          problems.push(`${file.name}: ${caught instanceof Error ? caught.message : 'falha no upload'}`)
        }
        setProgress({ done: index + 1, total: batch.length })
      }

      if (uploaded > 0) setNotice(`${uploaded} arquivo(s) enviados e validados. A aprovação anterior, se existente, foi invalidada.`)
      if (problems.length) setError(problems.join(' '))
      await loadMedia()
      onChanged?.()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Não foi possível enviar os arquivos.')
    } finally {
      setBusy(false)
      window.setTimeout(() => setProgress(null), 1200)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  useEffect(() => {
    if (initialFilesStarted.current || initialFiles.length === 0 || !supabase) return
    initialFilesStarted.current = true
    void uploadFiles(initialFiles).then(() => onInitialFilesProcessed?.())
  }, [initialFiles, onInitialFilesProcessed])

  const makePrimary = async (item: PropertyMedia) => {
    if (!supabase) return
    setBusy(true); setError(''); setNotice('')
    const { error: rpcError } = await supabase.rpc('set_property_media_primary', {
      target_property: propertyId, target_media: item.id,
    })
    if (rpcError) setError(rpcError.message)
    else { setNotice('Fotografia principal atualizada. A publicação deverá passar por nova aprovação.'); await loadMedia(); onChanged?.() }
    setBusy(false)
  }

  const remove = async (item: PropertyMedia) => {
    if (!supabase || !window.confirm('Excluir esta mídia? A publicação aprovada será invalidada.')) return
    setBusy(true); setError(''); setNotice('')
    const { error: rowError } = await supabase.from('property_media').delete().eq('id', item.id)
    if (rowError) { setError(rowError.message); setBusy(false); return }
    if (item.is_primary) {
      const fallback = media.find((candidate) => candidate.media_type === 'photo' && candidate.id !== item.id)
      if (fallback) {
        const { error: primaryError } = await supabase.rpc('set_property_media_primary', {
          target_property: propertyId, target_media: fallback.id,
        })
        if (primaryError) setError(`Mídia excluída; não foi possível definir a nova capa: ${primaryError.message}`)
      }
    }
    const { error: fileError } = await supabase.storage.from('property-media').remove([item.storage_path])
    if (fileError) setError(`Registro removido; o arquivo no armazenamento não pôde ser excluído: ${fileError.message}`)
    else setNotice('Mídia excluída e aprovação invalidada.')
    await loadMedia()
    onChanged?.()
    setBusy(false)
  }

  const reorder = async (from: number, to: number) => {
    const photos = media.filter((item) => item.media_type === 'photo')
    if (!supabase || from === to || to < 0 || to >= photos.length) return
    const [moved] = photos.splice(from, 1)
    photos.splice(to, 0, moved)
    const { error: rpcError } = await supabase.rpc('reorder_property_photos', {
      target_property: propertyId, photo_order: photos.map((item) => item.id),
    })
    if (rpcError) { setError(rpcError.message); await loadMedia(); return }
    setMedia((current) => {
      const order = new Map(photos.map((item, index) => [item.id, index]))
      return current.map((item) => item.media_type === 'photo' ? { ...item, sort_order: order.get(item.id) ?? item.sort_order } : item)
        .sort((a, b) => a.media_type === b.media_type ? a.sort_order - b.sort_order : a.media_type === 'photo' ? -1 : 1)
    })
    setNotice('Ordem das fotografias salva.')
    onChanged?.()
  }

  const dragStart = (event: DragEvent<HTMLElement>, id: string) => {
    event.dataTransfer.setData('text/property-media-id', id)
    event.dataTransfer.effectAllowed = 'move'
  }
  const dropOnPhoto = (event: DragEvent<HTMLElement>, targetId: string) => {
    event.preventDefault()
    const sourceId = event.dataTransfer.getData('text/property-media-id')
    const photos = media.filter((item) => item.media_type === 'photo')
    void reorder(photos.findIndex((item) => item.id === sourceId), photos.findIndex((item) => item.id === targetId))
  }

  const photos = media.filter((item) => item.media_type === 'photo')
  const videos = media.filter((item) => item.media_type === 'video')
  const validPhotos = photos.filter((item) => item.valid && item.processed).length
  const validVideos = videos.filter((item) => item.valid && item.processed).length
  const openFilePicker = (replacement?: PropertyMedia) => {
    const input = inputRef.current
    if (!input || busy) return
    setReplaceTarget(replacement ?? null)
    input.multiple = !replacement
    input.value = ''
    if (typeof input.showPicker === 'function') input.showPicker()
    else input.click()
  }
  const openPicker = () => openFilePicker()
  const replace = (item: PropertyMedia) => openFilePicker(item)
  const dropFiles = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragging(false)
    void uploadFiles(event.dataTransfer.files)
  }

  return <section className="property-media-manager">
    {!supabase && <div className="settings-error" role="status">A seleção de arquivos está disponível, mas o envio e o armazenamento exigem configurar o Supabase.</div>}
    <header className="property-media-header">
      <div><p className="panel-label">Fotografias e vídeos</p><p className="panel-subtitle">A publicação exige 15 fotografias e 1 vídeo validados.</p></div>
      <div className="property-media-counts"><span>Fotos <strong>{validPhotos}/15</strong></span><span>Vídeos <strong>{validVideos}/1</strong></span></div>
    </header>
    <div className={`property-media-dropzone ${dragging ? 'dragging' : ''}`} onDragOver={(event) => { event.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={dropFiles}>
      <ImagePlus size={22} />
      <div><strong>Arraste fotos e vídeos para esta área</strong><small>JPG, PNG, WebP, AVIF, MP4, MOV e WebM · até 100 MB por arquivo</small></div>
      <button type="button" className="secondary-button" disabled={busy} onClick={openPicker}><Upload size={14} />Escolher arquivos</button>
      <input ref={inputRef} className="visually-hidden-file" type="file" multiple={!replaceTarget} accept="image/jpeg,image/png,image/webp,image/avif,video/mp4,video/quicktime,video/webm" onChange={(event) => {
        if (event.target.files) void uploadFiles(event.target.files, replaceTarget || undefined)
        setReplaceTarget(null)
      }} />
    </div>
    {progress && <div className="media-upload-progress"><div><span>Enviando arquivos</span><strong>{progress.done}/{progress.total}</strong></div><progress max={progress.total} value={progress.done} /></div>}
    {error && <div className="settings-error" role="alert">{error}</div>}
    {notice && <div className="quality-message" role="status">{notice}</div>}
    {loading ? <p className="settings-loading">Carregando galeria…</p> : <>
      <div className="property-media-section"><h4><ImagePlus size={15} />Fotografias <span>{validPhotos} válidas · {photos.length - validPhotos} em validação</span></h4>
        <div className="property-photo-grid">{photos.map((item, index) => <article key={item.id} draggable={!busy} onDragStart={(event) => dragStart(event, item.id)} onDragOver={(event) => event.preventDefault()} onDrop={(event) => dropOnPhoto(event, item.id)} className="property-photo-card">
          {item.url ? <img src={item.url} alt={`Fotografia ${index + 1}`} /> : <div className="property-media-unavailable">Prévia indisponível</div>}
          <div className="property-media-meta"><span>{item.valid && item.processed ? 'Validada' : item.validation_note || 'Validando'}</span>{item.is_primary && <strong><Star size={12} /> Principal</strong>}</div>
          <div className="property-media-actions">
            {!item.is_primary && <button type="button" title="Definir como principal" disabled={busy} onClick={() => void makePrimary(item)}><Star size={13} /></button>}
            <button type="button" title="Substituir fotografia" disabled={busy} onClick={() => replace(item)}><Upload size={13} /></button>
            <button type="button" title="Mover para cima" disabled={busy || index === 0} onClick={() => void reorder(index, index - 1)}><ArrowUp size={13} /></button>
            <button type="button" title="Mover para baixo" disabled={busy || index === photos.length - 1} onClick={() => void reorder(index, index + 1)}><ArrowDown size={13} /></button>
            <button type="button" title="Excluir fotografia" disabled={busy} onClick={() => void remove(item)}><Trash2 size={13} /></button>
          </div>
        </article>)}
          {photos.length === 0 && <p className="empty-team">Nenhuma fotografia adicionada.</p>}
        </div>
      </div>
      <div className="property-media-section"><h4><Video size={15} />Vídeos <span>{validVideos} válidos · {videos.length - validVideos} em validação</span></h4>
        <div className="property-video-grid">{videos.map((item) => <article key={item.id} className="property-video-card">
          {item.url ? <video src={item.url} controls preload="metadata" /> : <div className="property-media-unavailable">Prévia indisponível</div>}
          <div className="property-media-meta"><span>{item.valid && item.processed ? 'Validado' : item.validation_note || 'Validando'}</span><div><button type="button" title="Substituir vídeo" disabled={busy} onClick={() => replace(item)}><Upload size={13} /></button><button type="button" title="Excluir vídeo" disabled={busy} onClick={() => void remove(item)}><Trash2 size={13} /></button></div></div>
        </article>)}
          {videos.length === 0 && <p className="empty-team">Nenhum vídeo adicionado.</p>}
        </div>
      </div>
    </>}
    {busy && <div className="media-busy"><LoaderCircle size={14} className="spin" /> Aguarde a conclusão da operação…</div>}
  </section>
}
