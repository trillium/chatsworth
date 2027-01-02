# canvas

The page as thirteen slides on one canvas, each as large as the screen. Nothing scrolls down: a long list goes on over more
pages of its slide. The controls are at the bottom, for your thumbs. Pick it with `"frontend": "canvas"` in the settings.

It uses the scripts of [web](../web/README.md) as they are. They hold the call and fill in the elements they know by id,
and `served.json` lists them. What is here only arranges those elements and moves between them, so it reads the page and
never the call. `test/frontends.test.ts` checks that each element they ask for is there.
