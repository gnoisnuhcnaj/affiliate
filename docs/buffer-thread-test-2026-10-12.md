# Buffer Thread Test Content013

User confirmed one new Threads post using Content013's photo and saved caption, followed by the saved previewComment. This is a new thread, not a comment attached to the original Content013 post.

## Result

- One createPost mutation submitted; no replay/retry.
- Buffer post ID: `6acc52d97db619a291582a6e`.
- Initial response: accepted/sending. Subsequent read-only query: sent.
- Root permalink: https://www.threads.com/@janxcxs/post/DeYQsq8kRU8
- Sent at: `2026-10-12T03:24:32.057Z` (10:24:32 WIB).
- Provider metadata threadCount=2, with root photo and text reply.
- Browser Threads verified both parts under @janxcxs: root caption and reply `Produk 2 Foto: https://shopee.co.id/safari-2foto` followed by `hiii`. Visible sequence 1/2 and 2/2. This confirms actual rendering, not merely accepted API payload.
- Screenshot capture timed out; DOM verification succeeded. Affiliate-QC completion ran in finally; no tabs intentionally retained.

## Scope and safety

- Original Content013 post https://www.threads.com/@janxcxs/post/DeWZ_jkFqQT remains unchanged.
- No new local Unggahan was created and the existing Content × platform record was not overwritten; this is an isolated live experiment.
- Server-only one-shot route `/api/automate-tools/buffer/thread-test` validates exact draft, media, channel profile and organization before sending. Durable app_settings claim `buffer_thread_test:content013:2026-10-12` prevents another send even if HTTP response is lost. Credentials are resolved/decrypted server-side and not returned or logged.
- Temporary experimental route is NOT a production feature; do not deploy it as a general publication API. Future integration needs dedicated design for mapping root/reply stages and preserving one Unggahan per Content/platform. Existing `supportsComments:false` remains correct for replies added to already-published posts.
- No standalone comment endpoint inferred; `metadata.threads.thread` authors a new root and its replies together.

## References

https://developers.buffer.com/reference.md — ThreadsPostMetadataInput.thread, ThreadedPostInput, CreatePostInput, ThreadsPostMetadata.threadCount.
