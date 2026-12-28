import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
/*
  El aislamiento entre orígenes, que es lo que permite a WebAssembly usar HILOS
  (`SharedArrayBuffer`). Sin él, la separación en stems cae a un solo hilo y
  tarda ocho veces más.

  El embedder va en `credentialless` y NO en `require-corp` a propósito: el mapa
  de profundidad baja los pesos de su modelo del CDN de Hugging Face, que manda
  `Access-Control-Allow-Origin` pero no `Cross-Origin-Resource-Policy`, así que
  con `require-corp` esa descarga se bloquearía y la profundidad dejaría de
  funcionar. `credentialless` deja pasar lo que se pide sin credenciales y
  mantiene el aislamiento. Desde el 2026-10-07 los pesos se sirven del propio
  origen si están en `public/modelos/` (el paquete distribuible los lleva y su
  servidor ya usa `require-corp`); aquí se mantiene `credentialless` porque en
  desarrollo pueden faltar y caer a Hugging Face.

  Las mismas dos cabeceras tienen que ir en el despliegue, no solo aquí.
*/
const AISLAMIENTO = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'credentialless',
}

export default defineConfig({
  plugins: [react()],
  server: { headers: AISLAMIENTO },
  preview: { headers: AISLAMIENTO },
  optimizeDeps: {
    /*
      Las librerías pesadas que se cargan A DEMANDA: el mapa de profundidad,
      leer PSD, leer PDF/AI y separar stems (esta, solo desde un worker).

      Sin esto, Vite las descubre la PRIMERA vez que alguien importa un fichero
      de esos, las optimiza en ese momento y RECARGA la página — o sea, justo
      encima de la importación que las despertó, que se queda a medias. Pedirlas
      por adelantado cuesta un par de segundos al arrancar el servidor y ahorra
      ese fallo (solo pasa en desarrollo; compilado no existe).
    */
    include: ['@huggingface/transformers', 'ag-psd', 'pdfjs-dist', 'onnxruntime-web'],
  },
})
