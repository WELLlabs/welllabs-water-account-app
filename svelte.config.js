import adapter from '@sveltejs/adapter-static';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/** @type {import('@sveltejs/kit').Config} */
const config = {
	preprocess: vitePreprocess(),
	kit: {
		adapter: adapter({
            // Change 'build' to your desired folder name
            pages: 'build',
            assets: 'build',
            fallback: 'index.html',
            // Write .gz/.br next to each JS, CSS, HTML, JSON and wasm file: nginx's gzip_static serves them
            // as they are instead of compressing every response again
            precompress: true
        })
	}
};

export default config;
