# Contributing

Thanks for helping. fitget is small, so most changes touch one block, one metric or one part of a designer.

1. Fork the repository and make a branch.
2. Run `npm ci`, then make your change. Engine code lives in `src/engine/`, Scriptable code in `src/scriptable/`.
3. Run `npm run check`. It runs lint, the type checker, the build, the tests and the size budget, like CI.
4. Commit the files `npm run build` wrote along with your change.
5. Open a pull request that says what changed and why. For a new or changed block, attach a screenshot from the designer.

The lint messages say what to do instead of the code they flag. If a rule seems wrong for your case, say so in the pull request rather than disabling it.

Never commit a Google client file, a token, or anyone's health data. CI scans for secrets.
