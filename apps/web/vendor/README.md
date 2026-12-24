# Vendored packages

`solvro-feedback-<version>-<commit>.tgz` is `@solvro/feedback`, packed from that commit of the widget's repository because it is not on npm yet. pnpm checks it against `pnpm-lock.yaml` on every install. To compare it by hand:

```bash
cd apps/web/vendor && shasum -a 256 -c SHA256SUMS
```

## Update the file

```bash
apps/web/vendor/update.sh ../path/to/the/widget/repository
```

It builds and packs the commit checked out there, replaces the file, its checksum and the dependency, and installs it. Commit everything it changed.

## Switch to the published version

```bash
pnpm --filter @testownik/web remove @solvro/feedback
pnpm --filter @testownik/web add @solvro/feedback
rm -r apps/web/vendor
```

Nothing else changes: the imports stay the same.
