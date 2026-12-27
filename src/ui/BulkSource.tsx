import { t } from '../i18n'
import {
  useStore,type ModSource
} from '../store/useStore'
import { STEM_LABEL } from '../engine/stemModels'
import { AUDIO_STEMS } from '../store/tree'
import { fuenteDeValor } from './paramFormat'


export function BulkSource({ onPick }: { onPick: (source: ModSource) => void }) {
  const lfos = useStore((s) => s.lfos)
  return (
    <div className="slider-row bulk-source">
      <span className="audio-label">{t('Todos los mandos')}</span>
      <select
        className="source-select"
        value=""
        onChange={(e) => {
          const v = e.target.value
          if (!v) return
          onPick(fuenteDeValor(v))
          e.target.value = ''
        }}
      >
        <option value="">—</option>
        <option value="audio">{t('Al sonido')}</option>
        {AUDIO_STEMS.map((st) => (
          <option key={st} value={`audio:${st}`}>
            {`A ${STEM_LABEL[st].toLowerCase()}`}
          </option>
        ))}
        {lfos.map((l) => (
          <option key={l.id} value={`lfo:${l.id}`}>
            A {l.name}
          </option>
        ))}
      </select>
    </div>
  )
}
