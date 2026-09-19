import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  optimizeDeps: {
    /*
      Las tres librerías pesadas que se cargan A DEMANDA: el mapa de
      profundidad, leer PSD y leer PDF/AI.

      Sin esto, Vite las descubre la PRIMERA vez que alguien importa un fichero
      de esos, las optimiza en ese momento y RECARGA la página — o sea, justo
      encima de la importación que las despertó, que se queda a medias. Pedirlas
      por adelantado cuesta un par de segundos al arrancar el servidor y ahorra
      ese fallo (solo pasa en desarrollo; compilado no existe).
    */
    include: ['@huggingface/transformers', 'ag-psd', 'pdfjs-dist'],
  },
})
