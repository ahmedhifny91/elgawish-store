import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base: './' علشان التطبيق يشتغل على GitHub Pages تحت أي اسم مستودع
export default defineConfig({
  plugins: [react()],
  base: './',
})
