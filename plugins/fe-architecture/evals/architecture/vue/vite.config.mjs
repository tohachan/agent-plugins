import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { entriesFixture } from './fixture.mjs';

export default defineConfig({ plugins: [vue(), entriesFixture()] });
