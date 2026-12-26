import { defineConfig } from 'vite';
export default defineConfig({ server: { host: '0.0.0.0', port: 3000, allowedHosts: true, watch: { ignored: ['**/assets-src/**', '**/tools/**/*.py', '**/tools/**/out/**'] } }, build: { target: 'es2022', chunkSizeWarningLimit: 6000 } });
