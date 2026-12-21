# GENRAL TV API — Native JSON format, Vercel

Deploy from a private GitHub repository, Framework Preset Other. No external dependencies.
Set API_AES_PASS in Vercel's Environment Variables to the value from the supplied Python catalog script.
Set APP_ID and API_HOST only if needed.

Native routes:
- GET /api/categories — array of {id,title,logo,url}
- GET /api/channels?category=1 — array of {id,title,logo,category_id,category,servers}
- GET /api/stream?id=123&category=1 — native channel object with servers containing name,type,url,headers
- GET /play/123.m3u8?category=1 — stable local playback URL that resolves the approved GENRAL HLS source
- GENRAL endpoints with obfuscated suffixes such as `mono.json` are preserved and treated as playlist sources.
- GET /api/search?q=word
- /categories, /channels, /stream and /search are equivalent short paths.

IDs in examples are illustrative. Fetch sources at channel playback time. When calling /api/stream pass the category to avoid scanning every category on Vercel.

For playback set PLAYBACK_HOSTS to comma-separated domains you are authorized to distribute, e.g. media.example.com,cdn.example.com (example placeholders).
Direct sources already supplied in the catalog are returned only for these hosts. For a provider requiring signing, use your authorized playback URLs instead by setting PLAYBACK_SOURCES_JSON, e.g.
{"123":[{"name":"HD","url":"https://media.example.com/live.m3u8","headers":{"User-Agent":"MyPlayer"}}]}
If no authorized direct source exists the stream route returns 404. Use the returned headers in your player.
No stream token forgery, DRM licenses, anti-bot evasion, or video-segment proxy. Cache is per running function instance, and may reset on cold starts.
