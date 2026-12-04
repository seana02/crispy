import { defineConfig } from 'vite';
import solidPlugin from 'vite-plugin-solid';

export default defineConfig(({ mode }) => ({
    plugins: [solidPlugin()],
    server: {
        port: 3000,
        proxy: {
            '/api': mode === 'desktop'
                ? { taraget: 'http://localhost:8080', bypass: () => false }
                : 'http://localhost:8080',
        },
    },
    build: {
        target: 'esnext',
        ...(mode === 'desktop' && { outDir: '../backend/cmd/desktop/dist', emptyOutDir: true }),
    },
    resolve: {
        alias: {
            '~': '/src',
        },
    },
    test: {
        environment: 'jsdom',
        globals: true,
        transformMode: {
            web: [/\.[jt]sx?$/],
        },
        deps: {
            optimizer: {
                web: {
                    include: [],
                },
            },
        },
    },
}));
