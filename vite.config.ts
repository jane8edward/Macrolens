import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import { visionGateway } from './server/vision'
import { visionOptions } from './src/visionConfig'

export default defineConfig(({mode}) => {
  const config = visionOptions(loadEnv(mode,process.cwd(),'VISION_'))
  return {
    plugins: [react(), tailwind(), visionGateway(config)],
    define: {__MEAL_VISION__:JSON.stringify(config)},
    server: {
      host: '127.0.0.1', port: 5173, strictPort: true,
      watch: { ignored: ['**/.env.local','**/.android-build/**','**/android/**','**/release/**'] },
    },
  }
})
