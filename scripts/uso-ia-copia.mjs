#!/usr/bin/env node
// Copia de seguridad de los transcripts de Claude Code del TFG y un índice de sesiones
// para redactar el apartado 12.15 de la memoria («Declaración de usos de IA»).
//
// Por qué: la guía docente exige declarar cada uso de IA con su prompt, y los prompts solo
// viven en los transcripts de ~/.claude/projects, que Claude Code borra pasado un tiempo.
// El git log guarda las fechas y el qué, pero no los prompts.
//
// Uso:  node scripts/uso-ia-copia.mjs
//   - copia los .jsonl de los proyectos del TFG a ~/Documents/TFG/uso-ia-transcripts/<proyecto>/
//     (fuera de Git: pesan decenas de MB y llevan datos de la máquina)
//   - escribe docs/uso-ia/sesiones.md con una fila por sesión: fechas, duración en mensajes y
//     los primeros encargos literales
// Se puede correr las veces que haga falta: solo añade o actualiza, nunca borra copias.

import { readdirSync, readFileSync, mkdirSync, copyFileSync, statSync, existsSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const HOME = homedir()
const ORIGEN = join(HOME, '.claude', 'projects')
const DESTINO = join(HOME, 'Documents', 'TFG', 'uso-ia-transcripts')
const REPO = join(dirname(fileURLToPath(import.meta.url)), '..')
const INDICE = join(REPO, 'docs', 'uso-ia', 'sesiones.md')

// Carpeta del harness → nombre corto. Las dos patas del TFG: el software y el hub UDIT.
const PROYECTOS = {
  '-Users-hugorodriguezortega-Projects-clients-audioreactive': 'audioreactive',
  '-Users-hugorodriguezortega-Projects-clients-udit': 'udit',
}

// Mensajes de usuario que no son encargos: salidas de comandos locales, avisos del sistema,
// resultados de herramientas.
const RUIDO = /^<(local-command|command-name|command-message|system-reminder|task-notification)|^Caveat:|^\[Request interrupted/

function textoDeUsuario(entrada) {
  if (entrada.type !== 'user' || entrada.isMeta) return null
  const c = entrada.message?.content
  let t = null
  if (typeof c === 'string') t = c
  else if (Array.isArray(c)) {
    const partes = c.filter((p) => p.type === 'text').map((p) => p.text)
    if (partes.length && !c.some((p) => p.type === 'tool_result')) t = partes.join('\n')
  }
  if (!t) return null
  t = t.trim()
  if (!t || RUIDO.test(t)) return null
  return t
}

function resumir(fichero) {
  const lineas = readFileSync(fichero, 'utf8').split('\n')
  const encargos = []
  let primera = null
  let ultima = null
  for (const l of lineas) {
    if (!l) continue
    let e
    try { e = JSON.parse(l) } catch { continue }
    if (e.timestamp) {
      if (!primera || e.timestamp < primera) primera = e.timestamp
      if (!ultima || e.timestamp > ultima) ultima = e.timestamp
    }
    const t = textoDeUsuario(e)
    if (t) encargos.push(t)
  }
  return { primera, ultima, encargos }
}

const una = (t, n) => {
  const s = t.replace(/\s+/g, ' ').replace(/\|/g, '\\|')
  return s.length > n ? s.slice(0, n - 1) + '…' : s
}

mkdirSync(dirname(INDICE), { recursive: true })
const filas = []
let copiadas = 0

for (const [carpeta, nombre] of Object.entries(PROYECTOS)) {
  const src = join(ORIGEN, carpeta)
  if (!existsSync(src)) continue
  const dst = join(DESTINO, nombre)
  mkdirSync(dst, { recursive: true })
  for (const f of readdirSync(src).filter((x) => x.endsWith('.jsonl'))) {
    const a = join(src, f)
    const b = join(dst, f)
    // Una sesión sigue creciendo mientras dura: se recopia si el original es más nuevo.
    if (!existsSync(b) || statSync(a).mtimeMs > statSync(b).mtimeMs) {
      copyFileSync(a, b)
      copiadas++
    }
  }
  // El índice se hace sobre la COPIA, que conserva también las sesiones ya borradas del origen.
  for (const f of readdirSync(dst).filter((x) => x.endsWith('.jsonl'))) {
    const r = resumir(join(dst, f))
    if (!r.encargos.length) continue
    filas.push({ proyecto: nombre, id: f.replace('.jsonl', ''), ...r })
  }
}

filas.sort((x, y) => (x.primera ?? '').localeCompare(y.primera ?? ''))

const dia = (ts) => (ts ?? '').slice(0, 10)
let md = `# Sesiones con IA — índice de transcripts

> Generado por \`node scripts/uso-ia-copia.mjs\`. **No editar a mano**: se reescribe cada vez.
> Es la materia prima de \`docs/USO-IA.md\` y del apartado 12.15 de la memoria. Los transcripts
> completos están copiados fuera de Git, en \`~/Documents/TFG/uso-ia-transcripts/\`.
>
> Lo que NO cubre: las sesiones anteriores a la primera copia que Claude Code ya había borrado
> (en este Mac, todo lo anterior al 2026-09-06) y las del otro Mac, que hay que copiar desde allí.
> Para ese hueco, la fuente es el \`git log\`.

| Fecha | Proyecto | Sesión | Mensajes | Primer encargo | Otros encargos |
|---|---|---|---:|---|---|
`
for (const f of filas) {
  const fecha = dia(f.primera) === dia(f.ultima) ? dia(f.primera) : `${dia(f.primera)} → ${dia(f.ultima)}`
  const otros = f.encargos.slice(1, 4).map((t) => `«${una(t, 90)}»`).join(' · ')
  md += `| ${fecha} | ${f.proyecto} | \`${f.id.slice(0, 8)}\` | ${f.encargos.length} | «${una(f.encargos[0], 220)}» | ${otros} |\n`
}
writeFileSync(INDICE, md)
console.log(`${copiadas} transcripts copiados a ${DESTINO}; ${filas.length} sesiones en ${INDICE}`)
