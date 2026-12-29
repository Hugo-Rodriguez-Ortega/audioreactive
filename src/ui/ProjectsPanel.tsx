import { t } from '../i18n'
import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store/useStore'
import { useProjects } from '../store/useProjects'
import type { ProjectRecord } from '../store/persist'
import { SaveCancelled, pickSaveTarget } from '../engine/saveTarget'
import { StorageNote } from './StorageNote'
import { formatBytes } from '../store/storage'

function fmtDate(ts: number): string {
  const d = new Date(ts)
  const today = new Date()
  const sameDay = d.toDateString() === today.toDateString()
  return sameDay
    ? d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

/** The project thumbnail: it creates (and releases) the blob URL by itself. */
function Thumb({ blob }: { blob: Blob | null }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!blob) {
      setUrl(null)
      return
    }
    const u = URL.createObjectURL(blob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [blob])
  return url ? (
    <img className="project-thumb" src={url} alt="" />
  ) : (
    <span className="project-thumb empty" />
  )
}

/**
 * Projects saved in this browser. Each one carries its images, its audio and
 * its effects; the active one saves itself while you work.
 */
export function ProjectsPanel() {
  const activeId = useProjects((s) => s.activeId)
  const list = useProjects((s) => s.list)
  const switching = useProjects((s) => s.switching)
  const switchTo = useProjects((s) => s.switchTo)
  const createNew = useProjects((s) => s.createNew)
  const duplicateActive = useProjects((s) => s.duplicateActive)
  const removeProject = useProjects((s) => s.removeProject)
  const rename = useProjects((s) => s.rename)
  const exportActive = useProjects((s) => s.exportActive)
  const importFromFile = useProjects((s) => s.importFromFile)
  const isExporting = useStore((s) => s.isExporting)

  const importInput = useRef<HTMLInputElement>(null)
  const [editingName, setEditingName] = useState<string | null>(null)
  const [importError, setImportError] = useState<string | null>(null)
  const [saveState, setSaveState] = useState<{
    kind: 'saving' | 'ok' | 'error'
    text: string
  } | null>(null)
  const blocked = switching || isExporting

  const active = list.find((r) => r.id === activeId)

  function onDelete(record: ProjectRecord) {
    // Delete with confirmation: it takes images, audio and effects with it.
    if (window.confirm(t('¿Borrar el proyecto «{0}»? No se puede deshacer.', record.name))) {
      void removeProject(record.id)
    }
  }

  // While the file is being written, closing the tab would leave it empty on
  // disk (the dialog creates it before anything is written): ask first.
  const saving = saveState?.kind === 'saving'
  useEffect(() => {
    if (!saving) return
    const hold = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', hold)
    return () => window.removeEventListener('beforeunload', hold)
  }, [saving])

  async function onExportFile() {
    // The destination first: it makes use of the click gesture (see
    // `saveTarget.ts`) and avoids packing the whole project if you are going to
    // cancel.
    let destino
    try {
      destino = await pickSaveTarget({
        baseName: (active?.name ?? 'proyecto').replace(/[/\\:*?"<>|]+/g, '-'),
        extension: 'arproj',
        mimeType: 'application/octet-stream',
        description: t('Proyecto de Audio Reactive'),
        rememberAs: 'project',
      })
    } catch (e) {
      if (!(e instanceof SaveCancelled)) console.error(e)
      return
    }
    // Every step is said out loud. A save that failed in silence once left a
    // 0-byte file that looked like a good one.
    setSaveState({ kind: 'saving', text: t('Guardando {0}… no cierres la pestaña.', destino.fileName) })
    try {
      const out = await exportActive()
      if (!out) throw new Error(t('No hay proyecto abierto'))
      await destino.write(out.blob)
      setSaveState({
        kind: 'ok',
        text: destino.chosen
          ? t('Guardado {0} ({1}).', destino.fileName, formatBytes(out.blob.size))
          : t('{0} ({1}) va a Descargas.', destino.fileName, formatBytes(out.blob.size)),
      })
    } catch (e) {
      console.error(e)
      const why = e instanceof Error ? e.message : String(e)
      setSaveState({
        kind: 'error',
        text: t('No se ha guardado {0} ({1}). El proyecto sigue a salvo en este navegador: vuelve a exportarlo.', destino.fileName, why),
      })
    }
  }

  async function onImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setImportError(null)
    try {
      await importFromFile(file)
    } catch (error) {
      setImportError(error instanceof Error ? error.message : String(error))
    }
  }

  return (
    <section className="group">
      <h2>{t('Proyectos')}</h2>

      {active && (
        <input
          className="project-name"
          value={editingName ?? active.name}
          disabled={blocked}
          onChange={(e) => setEditingName(e.target.value)}
          onFocus={() => setEditingName(active.name)}
          onBlur={() => {
            if (editingName !== null && editingName.trim() && editingName !== active.name) {
              void rename(active.id, editingName)
            }
            setEditingName(null)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
            if (e.key === 'Escape') setEditingName(null)
          }}
          title={t('Nombre del proyecto abierto · Enter para guardar')}
        />
      )}

      <div className="layer-actions">
        <button className="add-effect-btn" onClick={() => void createNew()} disabled={blocked}>
          {t('✚ Nuevo')}
        </button>
        <button
          className="add-effect-btn"
          onClick={() => void duplicateActive()}
          disabled={blocked || !active}
          title={t('Duplica el proyecto abierto con todo lo que contiene')}
        >
          {t('⧉ Duplicar')}
        </button>
        <button
          className="add-effect-btn"
          onClick={() => active && onDelete(active)}
          disabled={blocked || !active}
          title={t('Borra el proyecto abierto (imágenes, audio y efectos)')}
        >
          {t('✕ Borrar')}
        </button>
        <button
          className="add-effect-btn"
          onClick={() => void onExportFile()}
          disabled={blocked || !active || saving}
          title={t('Guarda el proyecto abierto como fichero .arproj (imágenes y audio incluidos)')}
        >
          {t('⤓ Exportar')}
        </button>
        <button
          className="add-effect-btn"
          onClick={() => importInput.current?.click()}
          disabled={blocked}
          title={t('Abre un fichero .arproj como proyecto nuevo')}
        >
          {t('⤒ Importar')}
        </button>
      </div>

      {saveState && (
        <p className={`project-save ${saveState.kind === 'error' ? 'export-error' : 'hint'}`}>
          {saveState.text}
        </p>
      )}
      {importError && <p className="export-error">{importError}</p>}

      <StorageNote />

      <input
        ref={importInput}
        type="file"
        accept=".arproj"
        hidden
        onChange={onImportFile}
      />

      {list.length > 1 && (
        <div className="project-list">
          {list.map((record) => (
            <button
              key={record.id}
              className={`project-row ${record.id === activeId ? 'active' : ''}`}
              onClick={() => void switchTo(record.id)}
              disabled={blocked || record.id === activeId}
              title={record.id === activeId ? t('Proyecto abierto') : t('Abrir este proyecto')}
            >
              <Thumb blob={record.thumbnail} />
              <span className="project-row-name">{record.name}</span>
              <span className="project-row-date">{fmtDate(record.updatedAt)}</span>
            </button>
          ))}
        </div>
      )}

      <p className="hint no-margin">
        {t('Cada proyecto guarda en este navegador sus imágenes, su audio y sus efectos, y se guarda solo mientras trabajas.')}
      </p>
    </section>
  )
}
