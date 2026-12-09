import { resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: {
        '@shared': resolve('src/shared')
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: {
        '@shared': resolve('src/shared')
      }
    }
  },
  renderer: {
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src'),
        '@shared': resolve('src/shared')
      }
    },
    plugins: [react()],
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            const normalized = id.replace(/\\/g, '/')
            if (normalized.includes('node_modules')) {
              if (normalized.includes('/prettier/')) {
                return 'prettier'
              }
              if (normalized.includes('/@codemirror/') || normalized.includes('/@lezer/')) {
                return 'vendor-codemirror'
              }
              if (
                normalized.includes('/sql-formatter/') ||
                normalized.includes('/yaml/') ||
                normalized.includes('/qrcode/') ||
                normalized.includes('/jose/') ||
                normalized.includes('/diff/') ||
                normalized.includes('/ajv/') ||
                normalized.includes('/ajv-formats/') ||
                normalized.includes('/zod/')
              ) {
                return 'vendor-tools'
              }
              if (normalized.includes('/graphql/')) {
                return 'graphql'
              }
              if (normalized.includes('/@openuidev/')) {
                return 'vendor-openui'
              }
              if (normalized.includes('/@xyflow/')) {
                return 'vendor-xyflow'
              }
              if (normalized.includes('/recharts/')) {
                return 'vendor-recharts'
              }
              if (
                normalized.includes('/react/') ||
                normalized.includes('/react-dom/') ||
                normalized.includes('/scheduler/') ||
                normalized.includes('/zustand/') ||
                normalized.includes('/@radix-ui/') ||
                normalized.includes('/lucide-react/') ||
                normalized.includes('/class-variance-authority/') ||
                normalized.includes('/clsx/') ||
                normalized.includes('/tailwind-merge/')
              ) {
                return 'vendor-ui'
              }
            }
            return undefined
          }
        }
      }
    }
  }
})
