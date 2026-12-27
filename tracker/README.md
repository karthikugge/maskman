# MaskMan tracker

The storefront uses the tracker API when it is served by FastAPI. This separate entry point needs no Supabase credentials, Celery or Redis. It does not serve the legacy admin API.

## Local service

Use Python 3.12 or 3.13 and Node.js 22 or newer. From the repository root, run the following in a development environment.

```sh
python -m pip install -r tracker/requirements.txt
python -m uvicorn tracker.api:app --host 127.0.0.1 --port 7868
```

Open http://127.0.0.1:7868/ for the storefront and /docs for the API. Run one process per state file. The service writes an atomic snapshot to ~/.maskman/prices.json or MASKMAN_STATE. It checks stores at startup and every 15 minutes. Requests for prices can refresh the data after a 60-second cooldown. The search model is downloaded on first inference to ~/.cache/maskman. To run the test suite, install httpx in the development environment and run `python -m unittest tracker.test_api`.

- GET /api/tracker/prices returns INR listings, history, model vectors and successful store checks.
- GET /api/tracker/history/{item} returns timestamp and price pairs for one variant. Timestamps are Unix milliseconds.
- GET /api/tracker/search?q=wireless%20earphones&budget=2000 ranks product descriptions with MiniLM. Optional store and exclude parameters narrow results by retailer name and excluded variant ID.

## Public site

GitHub Actions runs tracker/engine.py every six hours. This shares the API's Node collector, price-history logic and Python MiniLM indexing code. It commits prices.json with observed variants and reusable 384-dimensional int8 embeddings. Failed store requests retain older data. The job reports partial failures. History keeps one baseline per UTC day and price changes, up to 90 entries per variant.

GitHub Pages reads that snapshot and also checks the stores directly when the page loads, on refresh and every 15 minutes while visible. It runs query inference locally with Transformers.js and the same pinned [MiniLM model](https://huggingface.co/Xenova/all-MiniLM-L6-v2). New descriptions absent from the index are embedded on demand. The public site has no dependency on the local server or on Trimlune data. Custom product links, watchlists and alerts remain browser-local.

Prices are observations of the first available variant for each listing on the first 50-product page per store. Stock and checkout totals can change. Never mark a cached listing as a live response.
