<!-- The footer shared by the tool pages, matching the one on the home, About and Contact pages -->
<footer class="site-foot">
	<div class="site-foot-inner">
		<span>ai.welllabs.org</span>
		<a href="https://welllabs.org" target="_blank" rel="noopener noreferrer">WELL Labs Website · welllabs.org</a>
	</div>
</footer>

<style>
	.site-foot {
		border-top: 1px solid color-mix(in srgb, #00296b 14%, white);
		background: #f4f7fb;
		padding: 1.5rem 0 2rem;
		font-family: 'Montserrat', sans-serif;
	}

	.site-foot-inner {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0.75rem;
		width: min(1100px, calc(100% - 2rem));
		margin-inline: auto;
		color: color-mix(in srgb, #00296b 55%, white);
		font-size: 0.85rem;
	}

	.site-foot a {
		color: #1b75e0;
		font-weight: 600;
		text-decoration: none;
	}

	.site-foot a:hover {
		color: #00296b;
	}

	@media (max-width: 720px) {
		.site-foot-inner {
			flex-direction: column;
			align-items: flex-start;
			gap: 0.5rem;
		}
	}

	@media (max-width: 420px) {
		.site-foot-inner {
			width: min(1100px, calc(100% - 1.25rem));
		}
	}
</style>
