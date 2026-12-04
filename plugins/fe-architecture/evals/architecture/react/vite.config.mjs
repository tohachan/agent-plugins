import { defineConfig } from 'vite';
import { entriesFixture } from './fixture.mjs';

export default defineConfig({ plugins: [entriesFixture()] });
